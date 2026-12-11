// Manual check against real Stripe test mode. Not part of `npm test`.
// Run: STRIPE_TEST_KEY_FILE=path node test/live-stripe.manual.mjs
import { readFileSync } from "node:fs";
import { harness } from "./harness.mjs";

const key = readFileSync(process.env.STRIPE_TEST_KEY_FILE, "utf8").trim();
if (!key.startsWith("sk_test_")) throw new Error("only test-mode keys");
const realFetch = globalThis.fetch;
const h = harness({ after() {} }, { start: new Date().toISOString(), env: { STRIPE_SECRET_KEY: key, fetchImpl: realFetch } });
const stripe = async (method, p, form) => (await realFetch("https://api.stripe.com/v1/" + p, { method,
  headers: { Authorization: "Bearer " + key, "Content-Type": "application/x-www-form-urlencoded" },
  body: form && new URLSearchParams(form) })).json();
const money = c => "$" + (c / 100).toFixed(2);

async function pay(user, day, boxes = 1) {
  const run = (await h.api("GET", `/api/runs/umn-afternoon?day=${day}`, { token: user.token })).data;
  const created = await h.api("POST", `/api/runs/umn-afternoon/checkout?day=${day}`, { token: user.token,
    body: { quantities: [boxes, 0, 0, 0, 0, 0, 0, 0, 0, 0], stop: 0, useBalance: true, revision: run.paymentRevision, operationId: crypto.randomUUID() } });
  if (created.data.status !== "requires_payment") throw new Error(JSON.stringify(created));
  const pi = created.data.clientSecret.split("_secret_")[0];
  const early = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: user.token });
  const confirmed = await stripe("POST", `payment_intents/${pi}/confirm`, { payment_method: "pm_card_visa", return_url: "foodbudies://done" });
  const done = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: user.token });
  const again = await h.api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: user.token });
  return { pi, amount: created.data.amountCents, early: early.status, stripe: confirmed.status, done: done.status, again: again.status, run: done.data.run };
}
const refundsFor = async pi => (await stripe("GET", "refunds?payment_intent=" + pi)).data.map(r => r.status + " " + money(r.amount));

const today = (await h.api("GET", "/api/runs/umn-afternoon")).data.day;
console.log("今天的饭局:", today);

// 1) 一个人付款 → 收到真实 Stripe 扣款 → 再取消 → 退回原卡
const a = await h.login("测试A");
const p = await pay(a, today);
console.log(`1. 付款 ${money(p.amount)}：没付先确认=${p.early}(应402)  Stripe=${p.stripe}  确认订单=${p.done}  重复确认=${p.again}  已加入=${p.run.joined}`);
const w = await h.api("DELETE", `/api/runs/umn-afternoon?day=${today}`, { token: a.token, body: { operationId: crypto.randomUUID(), revision: p.run.paymentRevision, useBalance: false } });
await new Promise(r => setTimeout(r, 1500));
console.log(`   取消订单=${w.status}  Stripe 退款: ${await refundsFor(p.pi)}`);

// 2) 明天：10 人凑满 → 截单后结算 → 多付的钱进钱包
const tomorrow = new Date(Date.parse(today + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
h.setTime(today + "T15:30:00Z"); // 今天截单后，开放的是明天
const users = [];
for (let i = 0; i < 10; i++) { const u = await h.login("同学" + i); users.push({ u, ...(await pay(u, tomorrow)) }); }
console.log(`2. 明天 10 人各付 ${money(users[0].amount)}，全部成功=${users.every(x => x.stripe === "succeeded" && x.done === 200)}`);
h.setTime(tomorrow + "T15:30:00Z"); await h.cron();
const v = (await h.api("GET", `/api/runs/umn-afternoon?day=${tomorrow}`, { token: users[0].u.token })).data;
console.log(`   截单后: 状态=${v.phase}  人数=${v.count}  钱包退回=${money(v.wallet.balanceCents)}（运费 $5 预付，实际 $50/10=$5，应为 $0.00）`);

// 3) 后天：只有 2 人 → 不够 10 人取消 → 全额退回原卡
const day3 = new Date(Date.parse(tomorrow + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
const few = [];
for (let i = 0; i < 2; i++) few.push(await pay(await h.login("后天" + i), day3));
h.setTime(day3 + "T15:30:00Z"); await h.cron(); await h.cron();
await new Promise(r => setTimeout(r, 1500));
for (const f of few) console.log(`3. 人数不够取消，付了 ${money(f.amount)} → Stripe 退款: ${await refundsFor(f.pi)}`);
