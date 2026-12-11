const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const first = "2026-12-11";
const second = "2026-12-12";
const cutoff = day => Date.parse(day + "T15:00:00Z");

function fixture() {
  const values = new Map();
  const storage = {
    get length() { return values.size; },
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] ?? null
  };
  let pending = Promise.resolve();
  const locks = { request: (_, callback) => {
    const result = pending.then(callback);
    pending = result.catch(() => {});
    return result;
  } };
  let now = cutoff(first) - 1;
  function browser() {
    const context = vm.createContext({ localStorage: storage, navigator: { locks } });
    context.window = context;
    for (const file of ["pricing.js", "demo-wallet.js"]) {
      const source = fs.readFileSync(path.join(__dirname, "../dist", file), "utf8");
      vm.runInContext(source, context, { filename: file });
    }
    return context.FoodBuddiesDemoWallet;
  }
  const change = (wallet, day, args = {}) => {
    const { others = 19, foodCents = 500, legacyJoined = false, op } = args;
    const draft = {
      others, quantities: [foodCents / 500], stop: 0, phase: "open",
      joined: legacyJoined, index: legacyJoined ? others : null, settled: null
    };
    return wallet.run(day, cutoff(day), draft, foodCents, () => now, op);
  };
  return { browser, change, storage, clock(time) { now = time; } };
}
const pay = (id, revision, maxExternalCents, useBalance = false) => ({
  kind: "pay", operationId: id, revision, maxExternalCents, useBalance
});

test("first visit on a later date reconciles a closed order once across tabs", async () => {
  const f = fixture(), a = f.browser(), b = f.browser();
  const held = await f.change(a, first, { op: pay("new", 0, 1000) });
  assert.equal(held.seat.payment.prepaidCents, 1000);
  assert.equal(held.wallet.balanceCents, 0);

  f.clock(cutoff(second) - 10);
  const [one, two] = await Promise.all([f.change(a, second), f.change(b, second)]);
  for (const view of [one, two]) {
    assert.equal(view.wallet.balanceCents, 250);
    assert.equal(view.wallet.entries.length, 1);
    assert.equal(view.seat, null);
  }
  const previous = b.preview(first).seat;
  assert.equal(previous.settled.total, 750);
  assert.equal(previous.payment.finalFeeCents, 250);
  assert.equal(previous.payment.creditCents, 250);
  assert.equal(previous.payment.status, "settled");

  const reloaded = f.browser();
  assert.equal(reloaded.preview(second).wallet.balanceCents, 250);
  const next = await f.change(reloaded, second, { others: 8, op: pay("next", 0, 750, true) });
  assert.equal(next.wallet.balanceCents, 0);
  assert.equal(next.seat.payment.walletUsedCents, 250);
  assert.equal(next.seat.payment.externalPaidCents, 750);
  f.clock(cutoff(second));
  const failure = await f.change(reloaded, second);
  assert.equal(failure.seat.payment.status, "cancelled");
  assert.equal(failure.seat.payment.externalRefundCents, 750);
  assert.equal(failure.wallet.balanceCents, 250);
});

test("an edit or leave retry cannot double-charge or credit another tab", async () => {
  const f = fixture(), a = f.browser(), b = f.browser();
  const joined = await f.change(a, first, { op: pay("new", 0, 1000) });
  const edit = { foodCents: 1000, op: pay("edit", joined.seat.paymentRevision, 500) };
  const edited = await f.change(a, first, edit);
  const retried = await f.change(b, first, edit);
  assert.equal(retried.seat.paymentRevision, edited.seat.paymentRevision);
  assert.equal(retried.seat.payment.externalPaidCents, 1500);
  const stale = { kind: "leave", operationId: "stale", revision: joined.seat.paymentRevision };
  await assert.rejects(f.change(b, first, { op: stale }), /payment_changed/);
  const op = { kind: "leave", operationId: "leave", revision: edited.seat.paymentRevision };
  const [one, two] = await Promise.all([f.change(a, first, { op }), f.change(b, first, { op })]);
  for (const view of [one, two]) {
    assert.equal(view.seat.joined, false);
    assert.equal(view.seat.payment.externalRefundCents, 1500);
    assert.equal(view.wallet.balanceCents, 0);
    assert.equal(view.wallet.entries.length, 0);
  }
});

test("an unpaid legacy seat cannot create credit; sample reset preserves unrelated state", async () => {
  const f = fixture(), a = f.browser();
  const legacyKey = "foodbuddies.pool.v3.sample." + first;
  const otherMode = "foodbuddies.pool.v3.live-cart." + first;
  f.storage.setItem(legacyKey, "{}");
  f.storage.setItem(otherMode, "keep");
  f.clock(cutoff(first));
  const legacy = await f.change(a, first, { legacyJoined: true, op: { kind: "close" } });
  assert.equal(legacy.seat.joined, true);
  assert.equal(legacy.seat.payment, null);
  assert.equal(legacy.wallet.balanceCents, 0);
  assert.equal(legacy.wallet.entries.length, 0);
  await a.reset();
  assert.equal(a.preview(first).seat, null);
  assert.equal(f.storage.getItem(legacyKey), null);
  assert.equal(f.storage.getItem(otherMode), "keep");
});
