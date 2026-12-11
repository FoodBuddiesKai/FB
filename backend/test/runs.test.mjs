import assert from "node:assert/strict";
import test from "node:test";
import { basket, harness, uuid } from "./harness.mjs";

const DAY = "2026-12-11";
const NEXT = "2026-12-12";
const AFTER_CUTOFF = "2026-12-11T15:05:00Z"; // 09:05 Chicago

async function crowd(h, n, prefix = "u") {
  const users = [];
  for (let i = 0; i < n; i++) users.push(await h.login(prefix + i));
  return users;
}

test("anonymous visitors can read the open run, writes need sign-in", async t => {
  const h = harness(t);
  const run = await h.api("GET", "/api/runs/umn-afternoon");
  assert.equal(run.status, 200);
  assert.equal(run.data.day, DAY);
  assert.equal(run.data.phase, "open");
  assert.equal(run.data.count, 0);
  const write = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { body: {} });
  assert.equal(write.status, 401);
});

test("first prepay of a $5 box charges $10 by card and joins the run", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  const result = await h.prepay(a, DAY);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.checkout.amountCents, 1000);
  assert.equal(result.data.count, 1);
  assert.equal(result.data.joined, true);
  assert.equal(result.data.payment.status, "prepaid");
  assert.equal(result.data.payment.externalPaidCents, 1000);
  assert.equal(h.stripe.intents.get("pi_1").amount, 1000);
});

test("20 people: each pays $2.50 delivery, $2.50 returns to the wallet", async t => {
  const h = harness(t);
  const users = await crowd(h, 20);
  for (const u of users) assert.equal((await h.prepay(u, DAY)).status, 200);
  h.setTime(AFTER_CUTOFF);
  const view = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: users[19].token })).data;
  assert.equal(view.phase, "locked");
  assert.equal(view.payment.status, "settled");
  assert.equal(view.payment.finalFeeCents, 250);
  assert.equal(view.payment.creditCents, 250);
  assert.equal(view.wallet.balanceCents, 250);
  assert.equal(h.stripe.refunds.length, 0, "settled runs credit the wallet, not the card");
});

test("23 people: first 9 seats pay 218, the rest 217, total exactly $50", async t => {
  const h = harness(t);
  const users = await crowd(h, 23);
  for (const u of users) await h.prepay(u, DAY);
  h.setTime(AFTER_CUTOFF);
  await h.cron();
  let total = 0;
  for (const [i, u] of users.entries()) {
    const view = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: u.token })).data;
    assert.equal(view.payment.finalFeeCents, i < 9 ? 218 : 217);
    total += view.payment.finalFeeCents;
  }
  assert.equal(total, 5000);
  const last = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: users[22].token })).data;
  assert.equal(last.wallet.balanceCents, 283);
});

test("fewer than 10 people: run is cancelled and every card is refunded in full", async t => {
  const h = harness(t);
  const users = await crowd(h, 3);
  for (const u of users) await h.prepay(u, DAY, 2); // $10 food + $5 = $15 each
  h.setTime(AFTER_CUTOFF);
  await h.cron();
  assert.equal(h.stripe.refunds.length, 3);
  assert.deepEqual(h.stripe.refunds.map(r => r.amount), [1500, 1500, 1500]);
  const view = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: users[0].token })).data;
  assert.equal(view.phase, "cancelled");
  assert.equal(view.payment.status, "cancelled");
  assert.equal(view.payment.externalRefundCents, 1500);
  assert.equal(view.wallet.balanceCents, 0);
  await h.cron(); // idempotent
  assert.equal(h.stripe.refunds.length, 3);
});

test("withdrawing before cutoff refunds the card and frees the seat", async t => {
  const h = harness(t);
  const [a, b] = await crowd(h, 2);
  await h.prepay(a, DAY);
  await h.prepay(b, DAY);
  const before = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token })).data;
  const out = await h.api("DELETE", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token,
    body: { operationId: uuid(), revision: before.paymentRevision, useBalance: false } });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.equal(out.data.joined, false);
  assert.equal(out.data.count, 1);
  assert.equal(out.data.payment.status, "withdrawn");
  assert.equal(h.stripe.refunds.length, 1);
  assert.equal(h.stripe.refunds[0].payment_intent, "pi_1");
  assert.equal(h.stripe.refunds[0].amount, 1000);
});

test("growing the basket charges only the difference; shrinking refunds the card", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  await h.prepay(a, DAY, 1); // $10
  const grown = await h.prepay(a, DAY, 3); // $20 total, +$10
  assert.equal(grown.status, 200);
  assert.equal(grown.checkout.amountCents, 1000);
  assert.equal(grown.data.payment.externalPaidCents, 2000);
  const shrunk = await h.prepay(a, DAY, 1); // back to $10 → $10 refund
  assert.equal(shrunk.status, 200);
  assert.equal(shrunk.checkout.status, "completed");
  assert.equal(shrunk.data.payment.externalPaidCents, 1000);
  await h.cron();
  assert.deepEqual(h.stripe.refunds.map(r => [r.payment_intent, r.amount]), [["pi_2", 1000]]);
});

test("wallet balance pays part of the next day's prepay", async t => {
  const h = harness(t);
  const users = await crowd(h, 20);
  for (const u of users) await h.prepay(u, DAY);
  h.setTime(AFTER_CUTOFF); // next run (tomorrow) is open now
  await h.cron();
  const open = (await h.api("GET", "/api/runs/umn-afternoon", { token: users[0].token })).data;
  assert.equal(open.day, NEXT);
  assert.equal(open.wallet.balanceCents, 250);
  const next = await h.prepay(users[0], NEXT, 1, { useBalance: true });
  assert.equal(next.status, 200, JSON.stringify(next.data));
  assert.equal(next.checkout.amountCents, 750);
  assert.equal(next.data.payment.walletUsedCents, 250);
  assert.equal(next.data.wallet.balanceCents, 0);
});

test("a card payment that completes after cutoff is refunded and does not join", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  const run = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token })).data;
  const created = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { token: a.token,
    body: { ...basket(1), useBalance: false, revision: run.paymentRevision, operationId: uuid() } });
  assert.equal(created.data.status, "requires_payment");
  h.stripe.succeed("pi_1");
  h.setTime(AFTER_CUTOFF);
  const done = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: a.token });
  assert.equal(done.status, 409);
  assert.equal(done.data.error, "cutoff_reached");
  assert.equal(done.data.refunded, true);
  assert.deepEqual(h.stripe.refunds.map(r => r.payment_intent), ["pi_1"]);
  const again = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: a.token });
  assert.equal(again.status, 409);
  assert.equal(h.stripe.refunds.length, 1);
});

test("unpaid checkouts are not completed, and retries reuse the same PaymentIntent", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  const body = { ...basket(1), useBalance: false, revision: 0, operationId: uuid() };
  const first = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { token: a.token, body });
  const second = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { token: a.token, body });
  assert.equal(first.data.clientSecret, second.data.clientSecret);
  assert.equal(h.stripe.intents.size, 1);
  const done = await h.api("POST", `/api/checkouts/${first.data.checkoutId}/complete`, { token: a.token });
  assert.equal(done.status, 402);
  const other = await h.login("other");
  const stolen = await h.api("POST", `/api/checkouts/${first.data.checkoutId}/complete`, { token: other.token });
  assert.equal(stolen.status, 404);
});

test("Stripe webhook commits a paid checkout; bad signatures are rejected", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  const created = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { token: a.token,
    body: { ...basket(1), useBalance: false, revision: 0, operationId: uuid() } });
  const intent = h.stripe.succeed("pi_1");
  const payload = JSON.stringify({ type: "payment_intent.succeeded", data: { object: intent } });
  const bad = await h.api("POST", "/api/stripe/webhook", { body: payload, headers: { "Stripe-Signature": "t=1,v1=00" } });
  assert.equal(bad.status, 400);
  const t0 = Math.floor(h.now / 1000);
  const { createHmac } = await import("node:crypto");
  const sig = createHmac("sha256", "whsec_test").update(`${t0}.${payload}`).digest("hex");
  const ok = await h.api("POST", "/api/stripe/webhook", { body: payload, headers: { "Stripe-Signature": `t=${t0},v1=${sig}` } });
  assert.equal(ok.status, 200);
  const view = (await h.api("GET", `/api/runs/umn-afternoon?day=${DAY}`, { token: a.token })).data;
  assert.equal(view.joined, true);
  const done = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: a.token });
  assert.equal(done.status, 200);
  assert.equal(done.data.run.count, 1);
});

test("future days are rejected and invalid baskets fail validation", async t => {
  const h = harness(t);
  const [a] = await crowd(h, 1);
  const future = await h.api("GET", `/api/runs/umn-afternoon?day=2026-12-13`, { token: a.token });
  assert.equal(future.status, 409);
  const bad = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${DAY}`, { token: a.token,
    body: { quantities: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], stop: 0, useBalance: false, revision: 0, operationId: uuid() } });
  assert.equal(bad.status, 400);
});
