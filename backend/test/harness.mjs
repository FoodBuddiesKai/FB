// Test harness: in-memory SQLite behind a D1-compatible adapter, a controllable clock,
// an in-memory R2 bucket and a fake Stripe API.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { d1Adapter } from "./d1-fixture.mjs";
import worker from "../src/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const RealDate = Date;

export const uuid = () => randomUUID();
export const basket = (boxes = 1, stop = 0) => ({ quantities: [boxes, 0, 0, 0, 0, 0, 0, 0, 0, 0], stop });

// Smallest valid JPEG-shaped payload for photo upload tests.
export const tinyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]).toString("base64");

export function harness(t, { start = "2026-12-11T14:00:00Z", env: extraEnv = {} } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  let now = RealDate.parse(start); // 08:00 in Chicago
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  globalThis.Date = FakeDate;
  t.after(() => { globalThis.Date = RealDate; sqlite.close(); });
  sqlite.function("unixepoch", { varargs: true }, () => Math.floor(now / 1000));
  for (const file of readdirSync(path.join(root, "migrations")).filter(f => f.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(path.join(root, "migrations", file), "utf8"));
  }

  const media = new Map();
  const MEDIA = {
    async put(key, bytes) { media.set(key, bytes); },
    async get(key) { return media.has(key) ? { body: media.get(key) } : null; },
    async delete(keys) { for (const key of [].concat(keys)) media.delete(key); }
  };

  // Fake Stripe: PaymentIntents and refunds.
  const stripe = { intents: new Map(), refunds: [], calls: [], idempotency: new Map(), fail: null };
  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    stripe.calls.push({ method: init.method, path: u.pathname, body: init.body });
    const key = init.headers?.["Idempotency-Key"];
    if (key && stripe.idempotency.has(key)) return Response.json(stripe.idempotency.get(key));
    if (stripe.fail) return Response.json({ error: { code: stripe.fail } }, { status: 402 });
    const params = new URLSearchParams(init.body || "");
    let result;
    if (u.pathname === "/v1/payment_intents" && init.method === "POST") {
      const id = "pi_" + (stripe.intents.size + 1);
      result = { id, amount: Number(params.get("amount")), amount_received: 0, client_secret: id + "_secret",
        status: "requires_payment_method", metadata: { checkout_id: params.get("metadata[checkout_id]") } };
      stripe.intents.set(id, result);
    } else if (u.pathname.startsWith("/v1/payment_intents/")) {
      result = stripe.intents.get(u.pathname.slice("/v1/payment_intents/".length));
      if (!result) return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
    } else if (u.pathname === "/v1/refunds") {
      result = { id: "re_" + (stripe.refunds.length + 1), payment_intent: params.get("payment_intent"),
        amount: params.get("amount") ? Number(params.get("amount")) : null };
      stripe.refunds.push(result);
    } else if (u.hostname === "appleid.apple.com") {
      return Response.json({ keys: env.appleKeys || [] });
    } else if (u.hostname === "www.googleapis.com") {
      return Response.json({ keys: env.googleKeys || [] });
    } else {
      return Response.json({ error: { code: "unknown" } }, { status: 404 });
    }
    if (key) stripe.idempotency.set(key, result);
    return Response.json(result);
  }
  stripe.succeed = id => { const pi = stripe.intents.get(id); pi.status = "succeeded"; pi.amount_received = pi.amount; return pi; };

  const env = { DB: d1Adapter(sqlite), MEDIA, DEV_LOGIN: "1", ADMIN_IDS: "", APPLE_BUNDLE_ID: "com.foodbudies.app",
    STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PUBLISHABLE_KEY: "pk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", fetchImpl, ...extraEnv };

  const pending = [];
  async function api(method, pathname, { token, body, headers = {} } = {}) {
    const h = new Headers(headers);
    if (token) h.set("Authorization", "Bearer " + token);
    if (body !== undefined && !h.has("Content-Type")) h.set("Content-Type", "application/json");
    const response = await worker.fetch(new Request("https://api.test" + pathname, {
      method, headers: h, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body))
    }), env, { waitUntil: p => pending.push(p) });
    await Promise.all(pending.splice(0));
    const type = response.headers.get("Content-Type") || "";
    return { status: response.status, data: type.includes("json") ? await response.json() : await response.text() };
  }

  async function login(name) {
    const { status, data } = await api("POST", "/api/auth/dev", { body: { name } });
    if (status !== 200) throw new Error("login failed " + JSON.stringify(data));
    return { token: data.token, id: data.userId, name };
  }

  // Prepays `boxes` meals for the user on `day`; pays by card through the fake Stripe.
  async function prepay(user, day, boxes = 1, { useBalance = false, stop = 0 } = {}) {
    const run = (await api("GET", `/api/runs/umn-afternoon?day=${day}`, { token: user.token })).data;
    const operationId = uuid();
    const created = await api("POST", `/api/runs/umn-afternoon/checkout?day=${day}`, { token: user.token,
      body: { ...basket(boxes, stop), useBalance, revision: run.paymentRevision, operationId } });
    if (created.status !== 200) return created;
    if (created.data.status === "completed") return { status: 200, data: created.data.run, checkout: created.data };
    const intentId = created.data.clientSecret.replace(/_secret$/, "");
    stripe.succeed(intentId);
    const done = await api("POST", `/api/checkouts/${created.data.checkoutId}/complete`, { token: user.token });
    return { status: done.status, data: done.data.run ?? done.data, checkout: created.data };
  }

  return {
    env, api, login, prepay, stripe, media, sqlite,
    get now() { return now; },
    setTime(iso) { now = RealDate.parse(iso); },
    advance(ms) { now += ms; },
    async cron() { await worker.scheduled({}, env, { waitUntil: p => pending.push(p) }); await Promise.all(pending.splice(0)); }
  };
}
