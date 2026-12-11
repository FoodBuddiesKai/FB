// Stripe card payments for prepaying a run, plus refunds back to the original card.
// Uses the Stripe REST API directly (no SDK) so it runs on Cloudflare Workers.
import { HttpError, UUID, json, readJson } from "./http.mjs";
import { changeOrder, quotePayment, readAccount, scheduleFor, validBasket, validOrderRequest } from "./runs.mjs";
import { forDay } from "./schedule.mjs";

const API = "https://api.stripe.com/v1/";

function form(params, prefix = "", out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object") form(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

export async function stripeRequest(env, method, path, params = null, idempotencyKey = null) {
  if (!env.STRIPE_SECRET_KEY) throw new HttpError("payments_unavailable", 503);
  const headers = { Authorization: "Bearer " + env.STRIPE_SECRET_KEY };
  let body;
  if (params) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = form(params).toString();
  }
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const fetchImpl = env.fetchImpl || fetch;
  const response = await fetchImpl(API + path, { method, headers, body });
  const data = await response.json();
  if (!response.ok) {
    const err = new HttpError("payment_provider_error", 502, { detail: data?.error?.code || data?.error?.type || null });
    err.stripe = data?.error;
    throw err;
  }
  return data;
}

// POST /api/runs/umn-afternoon/checkout?day=YYYY-MM-DD
// Body: { quantities, stop, useBalance, revision, operationId }
// Wallet-covered changes complete at once; otherwise a PaymentIntent is created for the
// exact new card amount and the app confirms it with Stripe's PaymentSheet.
export async function createCheckout(request, env, database, url, participant) {
  const input = await readJson(request);
  if (!validBasket(input) || !validOrderRequest(input)) throw new HttpError("invalid_basket", 400);
  const schedule = scheduleFor(url.searchParams.get("day"), true);
  const checkoutId = input.operationId.toLowerCase();
  const order = { quantities: input.quantities, stop: input.stop, useBalance: input.useBalance,
    revision: input.revision, operationId: checkoutId };

  const existing = await database.prepare(`SELECT * FROM checkouts WHERE id = ?1`).bind(checkoutId).first();
  if (existing) {
    if (existing.participant_id !== participant || existing.request_json !== JSON.stringify(order))
      throw new HttpError("operation_conflict", 409);
    if (existing.status === "committed") return json({ status: "completed", run: (await readAccount(database, schedule, participant)).view });
    if (existing.status === "rejected") throw new HttpError("payment_changed", 409);
    const intent = await stripeRequest(env, "GET", "payment_intents/" + existing.payment_intent_id);
    return json(requiresPayment(env, existing.id, intent));
  }

  const before = await readAccount(database, schedule, participant, checkoutId);
  if (before.fingerprint !== undefined) {
    // A retry of a wallet-only change that already went through.
    const result = await changeOrder(database, "PUT", order, schedule, participant, { kind: "wallet" });
    return result.status === 200 ? json({ status: "completed", run: result.body }) : json(result.body, result.status);
  }
  if (before.view.phase !== "open") throw new HttpError("cutoff_reached", 409);
  if (input.revision !== before.view.paymentRevision) throw new HttpError("payment_changed", 409);
  const quote = quotePayment("PUT", order, before.view);

  if (quote.extraExternal === 0) {
    const result = await changeOrder(database, "PUT", order, schedule, participant, { kind: "wallet" });
    if (result.status !== 200) return json(result.body, result.status);
    return json({ status: "completed", run: result.body });
  }

  const intent = await stripeRequest(env, "POST", "payment_intents", {
    amount: quote.extraExternal,
    currency: "usd",
    automatic_payment_methods: { enabled: true },
    description: `FoodBudies ${schedule.day} prepay`,
    metadata: { checkout_id: checkoutId, participant_id: participant, service_day: schedule.day }
  }, "checkout-" + checkoutId);
  await database.prepare(`INSERT INTO checkouts (id, participant_id, run_id, service_day, request_json, amount_cents,
      payment_intent_id, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8) ON CONFLICT DO NOTHING`)
    .bind(checkoutId, participant, "umn-afternoon:" + schedule.day, schedule.day, JSON.stringify(order),
      quote.extraExternal, intent.id, Date.now()).run();
  return json(requiresPayment(env, checkoutId, intent));
}

function requiresPayment(env, checkoutId, intent) {
  return {
    status: "requires_payment",
    checkoutId,
    amountCents: intent.amount,
    clientSecret: intent.client_secret,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY || null,
    merchantDisplayName: "FoodBudies"
  };
}

// Commits a checkout whose PaymentIntent succeeded. Safe to call repeatedly and concurrently
// (from the app and from the webhook). If the order can no longer be applied (cutoff passed,
// order changed elsewhere) the card payment is refunded in full.
export async function commitCheckout(env, database, checkout, intent) {
  const schedule = forDay(checkout.service_day);
  const order = JSON.parse(checkout.request_json);
  if (intent.status !== "succeeded") return { status: 402, body: { error: "payment_incomplete", stripeStatus: intent.status } };
  if (checkout.status === "rejected") return { status: 409, body: { error: "payment_changed", refunded: true } };
  const received = intent.amount_received ?? intent.amount;
  const result = await changeOrder(database, "PUT", order, schedule, checkout.participant_id,
    { kind: "card", paymentIntentId: intent.id, amountCents: received });
  if (result.status === 200) {
    await database.prepare(`UPDATE checkouts SET status = 'committed' WHERE id = ?1 AND status = 'pending'`).bind(checkout.id).run();
    return { status: 200, body: { status: "completed", run: result.body } };
  }
  const marked = await database.prepare(`UPDATE checkouts SET status = 'rejected' WHERE id = ?1 AND status = 'pending'`)
    .bind(checkout.id).run();
  if (marked.meta.changes) {
    await stripeRequest(env, "POST", "refunds", { payment_intent: intent.id, reason: "requested_by_customer",
      metadata: { checkout_id: checkout.id, cause: result.body.error } }, "reject-" + checkout.id);
  }
  return { status: result.status, body: { ...result.body, refunded: true } };
}

// POST /api/checkouts/:id/complete — called by the app right after PaymentSheet succeeds.
export async function completeCheckout(env, database, checkoutId, participant) {
  if (!UUID.test(checkoutId)) throw new HttpError("not_found", 404);
  const checkout = await database.prepare(`SELECT * FROM checkouts WHERE id = ?1 AND participant_id = ?2`)
    .bind(checkoutId.toLowerCase(), participant).first();
  if (!checkout) throw new HttpError("not_found", 404);
  if (checkout.status === "committed") {
    return json({ status: "completed", run: (await readAccount(database, forDay(checkout.service_day), participant)).view });
  }
  const intent = await stripeRequest(env, "GET", "payment_intents/" + checkout.payment_intent_id);
  const result = await commitCheckout(env, database, checkout, intent);
  return json(result.body, result.status);
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyWebhook(payload, header, secret, toleranceSeconds = 300) {
  if (!secret || !header) return false;
  let timestamp = null;
  const signatures = [];
  for (const piece of header.split(",")) {
    const [k, v] = piece.split("=");
    if (k === "t") timestamp = Number(v);
    if (k === "v1" && v) signatures.push(v);
  }
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = await hmacHex(secret, `${timestamp}.${payload}`);
  return signatures.some(s => timingSafeEqual(s, expected));
}

// POST /api/stripe/webhook
export async function stripeWebhook(request, env, database) {
  const payload = await request.text();
  if (!(await verifyWebhook(payload, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET)))
    return json({ error: "invalid_signature" }, 400);
  const event = JSON.parse(payload);
  if (event.type === "payment_intent.succeeded") {
    const intent = event.data.object;
    const checkoutId = intent.metadata?.checkout_id;
    const checkout = checkoutId && await database.prepare(`SELECT * FROM checkouts WHERE id = ?1`).bind(checkoutId).first();
    if (checkout && checkout.payment_intent_id === intent.id && checkout.status !== "committed") {
      await commitCheckout(env, database, checkout, intent);
    }
  }
  return json({ received: true });
}

// Sends pending card refunds, newest card payments first. Each Stripe call has an idempotency
// key, so a crash between the Stripe call and the database update never double-refunds.
export async function processRefunds(env, database, limit = 20) {
  if (!env.STRIPE_SECRET_KEY) return 0;
  const { results: jobs } = await database.prepare(`SELECT * FROM refund_jobs WHERE status = 'pending' AND attempts < 8
    ORDER BY id LIMIT ?1`).bind(limit).all();
  let done = 0;
  for (const job of jobs) {
    try {
      let remaining = job.amount_cents - job.refunded_cents;
      const { results: cards } = await database.prepare(`SELECT * FROM card_payments WHERE participant_id = ?1 AND run_id = ?2
        AND refunded_cents < amount_cents ORDER BY created_at DESC, rowid DESC`).bind(job.participant_id, job.run_id).all();
      for (const card of cards) {
        if (remaining <= 0) break;
        const amount = Math.min(remaining, card.amount_cents - card.refunded_cents);
        await stripeRequest(env, "POST", "refunds", { payment_intent: card.payment_intent_id, amount,
          metadata: { refund_job: String(job.id) } }, `refund-${job.id}-${card.payment_intent_id}-${job.refunded_cents}`);
        await database.batch([
          database.prepare(`UPDATE card_payments SET refunded_cents = refunded_cents + ?2 WHERE payment_intent_id = ?1`)
            .bind(card.payment_intent_id, amount),
          database.prepare(`UPDATE refund_jobs SET refunded_cents = refunded_cents + ?2 WHERE id = ?1`).bind(job.id, amount)
        ]);
        job.refunded_cents += amount;
        remaining -= amount;
      }
      const status = remaining <= 0 ? "done" : "failed";
      await database.prepare(`UPDATE refund_jobs SET status = ?2, attempts = attempts + 1, last_error = ?3 WHERE id = ?1`)
        .bind(job.id, status, remaining > 0 ? "no_card_payment_left" : null).run();
      if (status === "done") done++;
    } catch (err) {
      await database.prepare(`UPDATE refund_jobs SET attempts = attempts + 1, last_error = ?2,
        status = CASE WHEN attempts + 1 >= 8 THEN 'failed' ELSE 'pending' END WHERE id = ?1`)
        .bind(job.id, String(err?.stripe?.code || err?.message || err).slice(0, 200)).run();
    }
  }
  return done;
}
