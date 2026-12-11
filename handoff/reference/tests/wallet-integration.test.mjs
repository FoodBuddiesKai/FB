import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const project = fileURLToPath(new URL("../", import.meta.url));
const source = (name) => readFileSync(path.join(project, name), "utf8");
const origin = "https://campus.example.test";
const firstDay = "2026-12-11";
const nextDay = "2026-12-12";
const quantities = (boxes = 1) => [boxes, 0, 0, 0, 0, 0, 0, 0, 0, 0];

import { d1Adapter } from "./support/d1-fixture.mjs";

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  let now = Date.parse(firstDay + "T14:00:00Z"); // 08:00 in Chicago.
  let databaseDelayMs = 0;
  class SimulatedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  sqlite.function("unixepoch", { varargs: true }, (...args) => {
    if (args.length && args[0] !== "now") throw new Error("Unexpected test timestamp " + args[0]);
    const seconds = (now + databaseDelayMs) / 1000;
    return args.includes("subsec") ? seconds : Math.floor(seconds);
  });
  for (const file of readdirSync(path.join(project, "drizzle")).filter(f => f.endsWith(".sql")).sort()) {
    sqlite.exec(source("drizzle/" + file));
  }
  const context = vm.createContext({
    Date: SimulatedDate, Intl, URL, Request, Response, Headers, TextEncoder, TextDecoder,
    atob, btoa, crypto: webcrypto, console, ASSET_MAP: {}
  });
  const workerParts = ["dist/menu-data.js", "dist/schedule.js", "worker/wallet.mjs", "worker/reminders.mjs", "worker/handler.mjs"];
  for (const name of workerParts) {
    vm.runInContext(source(name).replace("export default {", "this.worker = {"), context, { filename: name });
  }
  const env = { DB: d1Adapter(sqlite) };

  async function request(method, day, user, body) {
    const headers = new Headers({ "Content-Type": "application/json", Origin: origin });
    if (user) headers.set("oai-authenticated-user-id", user);
    const url = origin + "/api/runs/umn-afternoon?day=" + day;
    const response = await context.worker.fetch(new Request(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    }), env);
    return { status: response.status, data: await response.json() };
  }
  async function success(method, day, user, body) {
    const { status, data } = await request(method, day, user, body);
    assert.equal(status, 200, JSON.stringify({ method, day, user, data }));
    return data;
  }
  const get = (day, user) => success("GET", day, user);
  function payment(revision, maxExternalCents = 1000, useBalance = false) {
    return { mode: "test", operationId: randomUUID(), revision, maxExternalCents, useBalance };
  }
  function buyBody(revision = 0, options = {}) {
    const { boxes = 1, maxExternalCents = 1000, useBalance = false, stop = 0 } = options;
    return { quantities: quantities(boxes), stop, payment: payment(revision, maxExternalCents, useBalance) };
  }
  async function group(day, count) {
    for (let i = 0; i < count; i++) await success("PUT", day, "member-" + i, buyBody());
  }
  const at = (day, time) => { now = Date.parse(day + "T" + time + "Z"); };
  const delayDatabase = ms => { databaseDelayMs = ms; };
  return { sqlite, request, success, get, payment, buyBody, group, at, delayDatabase };
}

test("a $10 prepayment returns the exact delivery difference once, reusable across dates", async t => {
  const f = fixture(t);
  await f.group(firstDay, 20);
  const person = "member-0";
  const paid = await f.get(firstDay, person);
  assert.equal(paid.payment.prepaidCents, 1000);
  assert.equal(paid.payment.externalPaidCents, 1000);
  assert.equal(paid.wallet.balanceCents, 0);

  // This person never opened the first day's receipt after 9 am.
  f.at(nextDay, "14:00:00");
  const tomorrow = await f.get(nextDay, person);
  assert.equal(tomorrow.wallet.balanceCents, 250);
  const finished = await f.get(firstDay, person);
  assert.equal(finished.payment.status, "settled");
  assert.equal(finished.payment.finalFeeCents, 250);
  assert.equal(finished.payment.creditCents, 250);
  assert.deepEqual((await f.get(firstDay, person)).wallet, finished.wallet);
  assert.equal((await f.get(nextDay, "someone-else")).wallet.balanceCents, 0);

  const next = await f.success("PUT", nextDay, person, f.buyBody(tomorrow.paymentRevision, { useBalance: true, maxExternalCents: 750 }));
  assert.equal(next.payment.walletUsedCents, 250);
  assert.equal(next.payment.externalPaidCents, 750);
  assert.equal(next.wallet.balanceCents, 0);
  for (let i = 0; i < 8; i++) await f.success("PUT", nextDay, "new-" + i, f.buyBody());
  f.at(nextDay, "15:00:00");
  const failed = await f.get(nextDay, person);
  assert.equal(failed.count, 9);
  assert.equal(failed.payment.status, "cancelled");
  assert.equal(failed.payment.creditCents, 250);
  assert.equal(failed.payment.externalRefundCents, 750);
  assert.equal(failed.wallet.balanceCents, 250);
  assert.deepEqual((await f.get(nextDay, person)).wallet, failed.wallet);
});

for (const n of [10, 15, 23, 30]) {
  test(n + " members split exactly 5000 cents, preserving join-order remainders", async t => {
    const f = fixture(t);
    await f.group(firstDay, n);
    f.at(firstDay, "15:00:00");
    let fees = 0;
    for (let i = 0; i < n; i++) {
      const result = await f.get(firstDay, "member-" + i);
      const expected = Math.floor(5000 / n) + Number(i < 5000 % n);
      assert.equal(result.payment.finalFeeCents, expected);
      assert.equal(result.payment.creditCents, 500 - expected);
      assert.equal(result.wallet.balanceCents, 500 - expected);
      fees += result.payment.finalFeeCents;
    }
    assert.equal(fees, 5000);
  });
}

test("editing, leaving and rejoining never charge the cap twice or duplicate a refund", async t => {
  const f = fixture(t);
  const user = "editing-member";
  const first = f.buyBody();
  const paid = await f.success("PUT", firstDay, user, first);
  const replay = await f.success("PUT", firstDay, user, first);
  assert.equal(replay.paymentRevision, paid.paymentRevision);
  assert.deepEqual(replay.payment, paid.payment);
  const edit = f.buyBody(paid.paymentRevision, { boxes: 2, maxExternalCents: 500 });
  const added = await f.success("PUT", firstDay, user, edit);
  assert.equal(added.count, 1);
  assert.equal(added.payment.prepaidCents, 1500);
  assert.equal(added.payment.externalPaidCents, 1500);
  const smaller = await f.success("PUT", firstDay, user, f.buyBody(added.paymentRevision, { maxExternalCents: 0 }));
  assert.equal(smaller.payment.prepaidCents, 1000);
  assert.equal(smaller.payment.externalPaidCents, 1000);
  const leave = { payment: f.payment(smaller.paymentRevision, 0) };
  const left = await f.success("DELETE", firstDay, user, leave);
  assert.equal(left.count, 0);
  assert.equal(left.joined, false);
  assert.equal(left.payment.status, "withdrawn");
  assert.equal(left.payment.externalRefundCents, 1000);
  assert.equal(left.wallet.balanceCents, 0);
  const leftAgain = await f.success("DELETE", firstDay, user, leave);
  assert.deepEqual(leftAgain.payment, left.payment);
  const rejoined = await f.success("PUT", firstDay, user, f.buyBody(left.paymentRevision));
  assert.equal(rejoined.count, 1);
  assert.equal(rejoined.payment.prepaidCents, 1000);
  assert.equal(rejoined.wallet.balanceCents, 0);
  const oldReplay = await f.success("DELETE", firstDay, user, leave);
  assert.equal(oldReplay.joined, true);
});

test("server verifies authorization, amount, basket and stale or concurrent attempts", async t => {
  const f = fixture(t);
  const user = "member-0";
  const cheap = f.buyBody(0, { maxExternalCents: 1 });
  cheap.foodCents = 0; // Optional unknown amounts never override trusted catalog prices.
  const refused = await f.request("PUT", firstDay, user, cheap);
  assert.ok([400, 409].includes(refused.status), JSON.stringify(refused));
  assert.equal((await f.get(firstDay, user)).joined, false);
  assert.equal((await f.request("PUT", firstDay, user, { quantities: quantities(), stop: 0 })).status, 428);
  const invalid = f.buyBody();
  invalid.quantities[0] = -1;
  assert.equal((await f.request("PUT", firstDay, user, invalid)).status, 400);
  assert.equal((await f.request("PUT", firstDay, null, f.buyBody())).status, 401);
  await f.group(firstDay, 20);
  f.at(nextDay, "14:00:00");
  const available = await f.get(nextDay, user);
  const revision = available.paymentRevision;
  const bodyA = f.buyBody(revision, { useBalance: true, maxExternalCents: 750 });
  const bodyB = f.buyBody(revision, { useBalance: true, maxExternalCents: 750, stop: 1 });
  const responses = await Promise.all([bodyA, bodyB].map(body => f.request("PUT", nextDay, user, body)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const winning = responses.findIndex(r => r.status === 200);
  const winner = winning === 0 ? bodyA : bodyB;
  const conflicting = { ...winner, quantities: quantities(2) };
  assert.equal((await f.request("PUT", nextDay, user, conflicting)).status, 409);
  const after = await f.get(nextDay, user);
  assert.equal(after.count, 1);
  assert.equal(after.wallet.balanceCents, 0);
  assert.equal(after.payment.walletUsedCents, 250);
  assert.equal(after.payment.externalPaidCents, 750);
  assert.equal((await f.get(nextDay, "other-account")).payment, null);
});

test("a new day's payment can spend an earlier unvisited refund or preserve it", async t => {
  const f = fixture(t);
  await f.group(firstDay, 20);
  f.at(nextDay, "14:00:00");
  // Two tabs retry the same request without first fetching either day's receipt.
  const body = f.buyBody(0, { useBalance: true, maxExternalCents: 750 });
  const [first, duplicate] = await Promise.all([1, 2].map(() => f.success("PUT", nextDay, "member-1", body)));
  for (const purchase of [first, duplicate]) {
    assert.equal(purchase.payment.walletUsedCents, 250);
    assert.equal(purchase.payment.externalPaidCents, 750);
    assert.equal(purchase.wallet.balanceCents, 0);
    assert.equal(purchase.count, 1);
  }
  const cash = await f.success("PUT", nextDay, "member-2", f.buyBody());
  assert.equal(cash.payment.walletUsedCents, 0);
  assert.equal(cash.payment.externalPaidCents, 1000);
  assert.equal(cash.wallet.balanceCents, 250);
});

test("crossing the deadline while queued cannot mutate an order or duplicate settlement", async t => {
  const f = fixture(t);
  await f.group(firstDay, 20);
  const paid = await f.get(firstDay, "member-0");
  f.at(firstDay, "14:59:59");
  f.delayDatabase(1000);
  const edit = f.buyBody(paid.paymentRevision, { boxes: 2, maxExternalCents: 500 });
  assert.equal((await f.request("PUT", firstDay, "member-0", edit)).status, 409);
  assert.equal((await f.request("PUT", firstDay, "late-member", f.buyBody())).status, 409);
  f.at(firstDay, "15:00:00");
  f.delayDatabase(0);
  const settled = await Promise.all([1, 2, 3].map(() => f.get(firstDay, "member-0")));
  for (const result of settled) {
    assert.equal(result.count, 20);
    assert.equal(result.payment.prepaidCents, 1000);
    assert.equal(result.wallet.balanceCents, 250);
    assert.equal(result.wallet.entries.filter(entry => entry.deltaCents > 0).length, 1);
  }
});

test("reducing a mixed-tender order returns external funds first, then its wallet portion", async t => {
  const f = fixture(t);
  const user = "member-0";
  for (const day of [firstDay, nextDay, "2026-12-13", "2026-12-14", "2026-12-15"]) {
    f.at(day, "14:00:00");
    await f.group(day, 20);
  }
  const day = "2026-12-16";
  f.at(day, "14:00:00");
  const large = await f.success("PUT", day, user, f.buyBody(0, { boxes: 2, useBalance: true, maxExternalCents: 250 }));
  assert.equal(large.payment.walletUsedCents, 1250);
  assert.equal(large.payment.externalPaidCents, 250);
  assert.equal(large.wallet.balanceCents, 0);
  const cut = f.buyBody(large.paymentRevision, { maxExternalCents: 0 });
  const smaller = await f.success("PUT", day, user, cut);
  assert.equal(smaller.payment.walletUsedCents, 1000);
  assert.equal(smaller.payment.externalPaidCents, 0);
  assert.equal(smaller.wallet.balanceCents, 250);
  assert.deepEqual((await f.success("PUT", day, user, cut)).wallet, smaller.wallet);
  const leave = { payment: f.payment(smaller.paymentRevision, 0) };
  const withdrawn = await f.success("DELETE", day, user, leave);
  assert.equal(withdrawn.payment.creditCents, 1000);
  assert.equal(withdrawn.payment.externalRefundCents, 0);
  assert.equal(withdrawn.wallet.balanceCents, 1250);
});

test("legacy seats still participate but never manufacture prepaid money", async t => {
  const f = fixture(t);
  f.sqlite.prepare("INSERT INTO pool_participation (run_id,participant_id,quantities,pickup_stop) VALUES (?,?,?,?)")
    .run("umn-afternoon", "legacy", JSON.stringify(quantities()), 0);
  await f.group(firstDay, 19);
  f.at(firstDay, "15:00:00");
  const old = await f.get(firstDay, "legacy");
  assert.equal(old.count, 20);
  assert.equal(old.joined, true);
  assert.equal(old.payment, null);
  assert.equal(old.wallet.balanceCents, 0);
  assert.equal((await f.get(firstDay, "member-2")).wallet.balanceCents, 250);
});

test("an open 55-person run counts funded participants once and settles even beyond the 50-person flag", async t => {
  const f = fixture(t);
  await f.group(firstDay, 54);
  const visitor = "invite-recipient";

  // Opening and re-opening a dated invitation only reads the roster.
  for (const viewer of [null, visitor, visitor]) {
    const peek = await f.get(firstDay, viewer);
    assert.equal(peek.count, 54);
    assert.equal(peek.joined, false);
  }
  const alice = await f.success("PUT", firstDay, visitor, f.buyBody());
  assert.equal(alice.count, 55);
  const edit = f.buyBody(alice.paymentRevision, {boxes: 2, maxExternalCents: 500, stop: 1});
  const changed = await f.success("PUT", firstDay, visitor, edit);
  assert.equal(changed.payment.prepaidCents, 1500);
  assert.equal((await f.success("PUT", firstDay, visitor, edit)).count, 55);

  f.at(firstDay, "15:00:00");
  const earlySeat = await f.get(firstDay, "member-0");
  const lateSeat = await f.get(firstDay, visitor);
  // 50 seats pay 91¢, then five pay 90¢, together exactly $50.
  assert.equal(earlySeat.payment.finalFeeCents, 91);
  assert.equal(lateSeat.payment.finalFeeCents, 90);
  assert.equal(lateSeat.wallet.balanceCents, 410);
  assert.equal((await f.get(firstDay, visitor)).wallet.balanceCents, 410);
});
