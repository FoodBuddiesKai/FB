// Campus run roster, prepayment journal and wallet.
// Ported from the handoff reference (worker/wallet.mjs + worker/handler.mjs). The journal and
// settlement SQL are unchanged; what changed is identity (session tokens instead of a gateway
// header) and the external tender (Stripe card payments instead of simulated ones).
import { CAMPUS, DELIVERY_CENTS, MENU, MINIMUM_PEOPLE, PREPAID_FEE_CENTS, RUN, STOPS } from "./menu.mjs";
import { forDay, openRun } from "./schedule.mjs";
import { HttpError, UUID, json } from "./http.mjs";

export const runIdFor = day => RUN + ":" + day;

const snapshotSql = `
  WITH mine AS (
    SELECT sequence_id, quantities, pickup_stop
    FROM pool_participation
    WHERE run_id = ?1 AND participant_id = ?2
  )
  SELECT
    unixepoch('now') AS db_seconds,
    (SELECT COUNT(*) FROM pool_participation WHERE run_id = ?1) AS count,
    (SELECT sequence_id FROM mine) AS own_id,
    (SELECT COUNT(*) FROM pool_participation
     WHERE run_id = ?1 AND sequence_id < (SELECT sequence_id FROM mine)) AS own_index,
    (SELECT quantities FROM mine) AS quantities,
    (SELECT pickup_stop FROM mine) AS pickup_stop
`;

const paymentColumns = `participant_id, run_id, service_day, cutoff_seconds, revision,
  operation_id, request_fingerprint, attempt_id, kind, food_cents, wallet_used_cents,
  external_paid_cents, credit_cents, external_refund_cents, final_fee_cents, wallet_delta_cents, created_at`;

// ?1 is the participant, or NULL to settle every participant (scheduled job).
const duePayments = `(?1 IS NULL OR p.participant_id = ?1) AND p.cutoff_seconds <= unixepoch('now')
  AND p.kind IN ('prepay','edit')
  AND NOT EXISTS (SELECT 1 FROM pool_payments n WHERE n.participant_id = p.participant_id
    AND n.run_id = p.run_id AND n.revision > p.revision)`;

// Exact-cent split: the first (5000 % n) seats pay one cent more, so the run sums to exactly 5000.
const settleSql = `
  WITH due AS (
    SELECT p.*,
      (SELECT COUNT(*) FROM pool_participation s WHERE s.run_id = p.run_id) AS members,
      (SELECT COUNT(*) FROM pool_participation s WHERE s.run_id = p.run_id
        AND s.sequence_id < my.sequence_id) AS seat_index
    FROM pool_payments p
    JOIN pool_participation my ON my.run_id = p.run_id AND my.participant_id = p.participant_id
    WHERE ${duePayments}
  ), priced AS (
    SELECT due.*, CASE WHEN members >= ${MINIMUM_PEOPLE} THEN
      ${DELIVERY_CENTS} / members + (seat_index < ${DELIVERY_CENTS} % members) ELSE 0 END AS fee
    FROM due
  )
  INSERT INTO pool_payments (${paymentColumns})
  SELECT participant_id, run_id, service_day, cutoff_seconds, revision + 1,
    'settle:' || service_day, '', NULL, CASE WHEN members >= ${MINIMUM_PEOPLE} THEN 'settled' ELSE 'cancelled' END,
    food_cents, wallet_used_cents, external_paid_cents,
    CASE WHEN members >= ${MINIMUM_PEOPLE} THEN ${PREPAID_FEE_CENTS} - fee ELSE wallet_used_cents END,
    CASE WHEN members >= ${MINIMUM_PEOPLE} THEN 0 ELSE external_paid_cents END, fee,
    CASE WHEN members >= ${MINIMUM_PEOPLE} THEN ${PREPAID_FEE_CENTS} - fee ELSE wallet_used_cents END, cutoff_seconds * 1000
  FROM priced WHERE 1 ON CONFLICT DO NOTHING`;

// Every journal row that returns money to a card gets exactly one refund job.
const refundJobsSql = `
  INSERT INTO refund_jobs (journal_id, participant_id, run_id, amount_cents, created_at)
  SELECT p.id, p.participant_id, p.run_id, p.external_refund_cents, unixepoch('now') * 1000
  FROM pool_payments p
  WHERE p.external_refund_cents > 0 AND NOT EXISTS (SELECT 1 FROM refund_jobs j WHERE j.journal_id = p.id)`;

const paymentStatuses = { prepay: "prepaid", edit: "prepaid", withdraw: "withdrawn", settled: "settled", cancelled: "cancelled" };

function snapshot(row, schedule) {
  const joined = row.own_id !== null;
  // Phase and settlement use the same database second.
  const dbTime = row.db_seconds * 1000;
  const serverNow = Math.min(dbTime + 999, Math.max(Date.now(), dbTime));
  const phase = serverNow < schedule.cutoffAt ? "open" : row.count >= MINIMUM_PEOPLE ? "locked" : "cancelled";
  return {
    campus: CAMPUS,
    runId: RUN,
    day: schedule.day,
    cutoffAt: schedule.cutoffAt,
    serverNow,
    phase,
    count: row.count,
    joined,
    index: joined ? row.own_index : null,
    quantities: joined ? JSON.parse(row.quantities) : null,
    stop: joined ? row.pickup_stop : null
  };
}

function paymentDetails(record) {
  if (!record || record.wallet_used_cents + record.external_paid_cents === 0) return null;
  return {
    status: paymentStatuses[record.kind],
    foodCents: record.food_cents,
    prepaidCents: record.wallet_used_cents + record.external_paid_cents,
    walletUsedCents: record.wallet_used_cents,
    externalPaidCents: record.external_paid_cents,
    creditCents: record.credit_cents,
    externalRefundCents: record.external_refund_cents,
    finalFeeCents: record.final_fee_cents
  };
}

export async function settleDue(database, participant = null) {
  await database.batch([database.prepare(settleSql).bind(participant), database.prepare(refundJobsSql)]);
}

export async function readAccount(database, schedule, participant, operationId = null) {
  const runId = runIdFor(schedule.day);
  const roster = database.prepare(snapshotSql).bind(runId, participant);
  if (!participant) {
    return { view: { ...snapshot(await roster.first(), schedule), payment: null, paymentRevision: 0,
      wallet: { balanceCents: 0, entries: [] } } };
  }
  const reads = [
    roster,
    database.prepare(`SELECT * FROM pool_payments WHERE participant_id = ?1 AND run_id = ?2
      ORDER BY revision DESC LIMIT 1`).bind(participant, runId),
    database.prepare(`SELECT COALESCE(SUM(wallet_delta_cents), 0) AS balance,
      EXISTS(SELECT 1 FROM pool_payments p WHERE ${duePayments}) AS due
      FROM pool_payments WHERE participant_id = ?1`).bind(participant),
    database.prepare(`SELECT service_day AS day, kind, wallet_delta_cents AS deltaCents, created_at AS createdAt
      FROM pool_payments WHERE participant_id = ?1 AND wallet_delta_cents <> 0 ORDER BY id DESC LIMIT 30`).bind(participant)
  ];
  if (operationId) reads.push(database.prepare(`SELECT request_fingerprint FROM pool_payments
    WHERE participant_id = ?1 AND operation_id = ?2`).bind(participant, operationId));
  let rows = await database.batch(reads);
  if (rows[2].results[0].due) {
    rows = (await database.batch([database.prepare(settleSql).bind(participant),
      database.prepare(refundJobsSql), ...reads])).slice(2);
  }
  const record = rows[1].results[0];
  return {
    view: { ...snapshot(rows[0].results[0], schedule), payment: paymentDetails(record),
      paymentRevision: record?.revision || 0,
      wallet: { balanceCents: rows[2].results[0].balance, entries: rows[3].results } },
    fingerprint: rows[4]?.results[0]?.request_fingerprint
  };
}

export function validBasket(input) {
  return Boolean(input) && Array.isArray(input.quantities) && input.quantities.length === MENU.length &&
    input.quantities.every(q => Number.isInteger(q) && q >= 0 && q <= 30) &&
    input.quantities.some(q => q > 0) &&
    Number.isInteger(input.stop) && input.stop >= 0 && input.stop < STOPS.length;
}

export function validOrderRequest(input) {
  return Boolean(input) && typeof input.operationId === "string" && UUID.test(input.operationId) &&
    Number.isSafeInteger(input.revision) && input.revision >= 0 && typeof input.useBalance === "boolean";
}

export function quotePayment(method, input, view) {
  const previous = view.payment?.status === "prepaid" ? view.payment : null;
  const oldWallet = previous?.walletUsedCents || 0;
  const oldExternal = previous?.externalPaidCents || 0;
  if (method === "DELETE") {
    return { kind: "withdraw", food: previous?.foodCents || 0, walletUsed: oldWallet, external: oldExternal,
      credit: oldWallet, externalRefund: oldExternal, fee: 0, walletDelta: oldWallet, extraExternal: 0 };
  }
  const food = input.quantities.reduce((sum, quantity, i) => sum + quantity * MENU[i][2], 0);
  const difference = food + PREPAID_FEE_CENTS - oldExternal - oldWallet;
  const externalRefund = Math.min(oldExternal, Math.max(0, -difference));
  const credit = Math.max(0, -difference - externalRefund);
  const walletDebit = input.useBalance ? Math.min(view.wallet.balanceCents, Math.max(0, difference)) : 0;
  const extraExternal = Math.max(0, difference) - walletDebit;
  return { kind: previous ? "edit" : "prepay", food, walletUsed: oldWallet + walletDebit - credit,
    external: oldExternal + extraExternal - externalRefund, credit, externalRefund, fee: null,
    walletDelta: credit - walletDebit, extraExternal };
}

const writePaymentSql = `
  INSERT INTO pool_payments (${paymentColumns})
  SELECT ?1, ?2, ?3, ?4, ?5 + 1, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, unixepoch('now') * 1000
  WHERE unixepoch('now') < ?4 AND
    (SELECT COALESCE(MAX(revision), 0) FROM pool_payments WHERE participant_id = ?1 AND run_id = ?2) = ?5 AND
    (?17 IS NULL OR (SELECT COALESCE(SUM(wallet_delta_cents), 0) FROM pool_payments WHERE participant_id = ?1) = ?17)
  ON CONFLICT DO NOTHING`;

const ownsAttempt = `EXISTS (SELECT 1 FROM pool_payments WHERE participant_id = ?2 AND operation_id = ?3 AND attempt_id = ?4)`;

// Validates which day a request may address: any past day (to read), or the currently open run.
export function scheduleFor(dayParam, writing) {
  const open = openRun();
  if (dayParam === null || dayParam === undefined) {
    if (writing) throw new HttpError("day_required", 400);
    return open;
  }
  const schedule = forDay(dayParam);
  if (!schedule) throw new HttpError("invalid_day", 400);
  if (schedule.day > open.day) throw new HttpError("future_day", 409);
  return schedule;
}

/**
 * Applies a basket change or withdrawal. `tender` says how new money arrives:
 *   { kind: "wallet" }                                  — no new card money allowed
 *   { kind: "card", paymentIntentId, amountCents }      — a succeeded Stripe PaymentIntent
 * Returns { status, body }. Retrying the same operationId with the same request is idempotent.
 */
export async function changeOrder(database, method, input, schedule, participant, tender) {
  const runId = runIdFor(schedule.day);
  const changed = { status: 409, body: { error: "payment_changed" } };
  const closed = { status: 409, body: { error: "cutoff_reached" } };
  const operationId = input.operationId.toLowerCase();
  const maxExternalCents = tender.kind === "card" ? tender.amountCents : 0;
  const fingerprint = JSON.stringify([method, schedule.day, input.quantities ?? null, input.stop ?? null,
    input.revision, input.useBalance, maxExternalCents]);
  const before = await readAccount(database, schedule, participant, operationId);
  if (before.fingerprint !== undefined) {
    return before.fingerprint === fingerprint ? { status: 200, body: before.view } : changed;
  }
  if (before.view.phase !== "open") return closed;
  if (input.revision !== before.view.paymentRevision) return changed;
  if (method === "DELETE" && !before.view.joined) return changed;
  const quote = quotePayment(method, input, before.view);
  // A card payment must cover exactly the new money; otherwise the quote moved since checkout.
  if (quote.extraExternal !== maxExternalCents) return changed;
  const attempt = crypto.randomUUID();
  const journal = database.prepare(writePaymentSql).bind(participant, runId, schedule.day, schedule.cutoffAt / 1000,
    input.revision, operationId, fingerprint, attempt, quote.kind, quote.food, quote.walletUsed, quote.external,
    quote.credit, quote.externalRefund, quote.fee, quote.walletDelta, input.useBalance ? before.view.wallet.balanceCents : null);
  const roster = method === "DELETE"
    ? database.prepare(`DELETE FROM pool_participation WHERE run_id = ?1 AND participant_id = ?2 AND ${ownsAttempt}`)
      .bind(runId, participant, operationId, attempt)
    : database.prepare(`INSERT INTO pool_participation (run_id, participant_id, quantities, pickup_stop)
        SELECT ?1, ?2, ?5, ?6 WHERE ${ownsAttempt}
        ON CONFLICT (run_id, participant_id) DO UPDATE SET quantities = excluded.quantities, pickup_stop = excluded.pickup_stop`)
      .bind(runId, participant, operationId, attempt, JSON.stringify(input.quantities), input.stop);
  const statements = [journal, roster];
  if (tender.kind === "card") {
    statements.push(database.prepare(`INSERT INTO card_payments (payment_intent_id, participant_id, run_id, amount_cents, created_at)
      SELECT ?5, ?2, ?1, ?6, unixepoch('now') * 1000 WHERE ${ownsAttempt} ON CONFLICT DO NOTHING`)
      .bind(runId, participant, operationId, attempt, tender.paymentIntentId, tender.amountCents));
  }
  statements.push(database.prepare(refundJobsSql));
  await database.batch(statements);
  const after = await readAccount(database, schedule, participant, operationId);
  if (after.fingerprint === fingerprint) return { status: 200, body: after.view };
  return after.view.phase === "open" ? changed : closed;
}

export function publicRunInfo() {
  return {
    campus: CAMPUS, runId: RUN, deliveryCents: DELIVERY_CENTS, prepaidFeeCents: PREPAID_FEE_CENTS,
    minimumPeople: MINIMUM_PEOPLE,
    menu: MENU.map(([id, name, priceCents, category]) => ({ id, name, priceCents, category })),
    stops: STOPS
  };
}

export async function getRun(database, url, participant) {
  const schedule = scheduleFor(url.searchParams.get("day"), false);
  return json((await readAccount(database, schedule, participant)).view);
}

export async function withdraw(database, url, participant, input) {
  if (!validOrderRequest(input)) throw new HttpError("invalid_request", 400);
  const schedule = scheduleFor(url.searchParams.get("day"), true);
  const result = await changeOrder(database, "DELETE", input, schedule, participant, { kind: "wallet" });
  return json(result.body, result.status);
}
