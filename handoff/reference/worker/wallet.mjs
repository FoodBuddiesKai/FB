// Test-tender journal. Each row snapshots one order and records its signed wallet movement.
// Roster changes and payment events commit together in a D1 batch.
const paymentColumns = `participant_id, run_id, service_day, cutoff_seconds, revision,
  operation_id, request_fingerprint, attempt_id, kind, food_cents, wallet_used_cents,
  external_paid_cents, credit_cents, external_refund_cents, final_fee_cents, wallet_delta_cents, created_at`;

const duePayments = `p.participant_id = ?1 AND p.cutoff_seconds <= unixepoch('now')
  AND p.kind IN ('prepay','edit')
  AND NOT EXISTS (SELECT 1 FROM pool_test_payments n WHERE n.participant_id = p.participant_id
    AND n.run_id = p.run_id AND n.revision > p.revision)`;

const settleSql = `
  WITH due AS (
    SELECT p.*,
      (SELECT COUNT(*) FROM pool_participation s WHERE s.run_id = p.run_id) AS members,
      (SELECT COUNT(*) FROM pool_participation s WHERE s.run_id = p.run_id
        AND s.sequence_id < my.sequence_id) AS seat_index
    FROM pool_test_payments p
    JOIN pool_participation my ON my.run_id = p.run_id AND my.participant_id = p.participant_id
    WHERE ${duePayments}
  ), priced AS (
    SELECT due.*, CASE WHEN members >= 10 THEN
      5000 / members + (seat_index < 5000 % members) ELSE 0 END AS fee
    FROM due
  )
  INSERT INTO pool_test_payments (${paymentColumns})
  SELECT participant_id, run_id, service_day, cutoff_seconds, revision + 1,
    'settle:' || service_day, '', NULL, CASE WHEN members >= 10 THEN 'settled' ELSE 'cancelled' END,
    food_cents, wallet_used_cents, external_paid_cents,
    CASE WHEN members >= 10 THEN 500 - fee ELSE wallet_used_cents END,
    CASE WHEN members >= 10 THEN 0 ELSE external_paid_cents END, fee,
    CASE WHEN members >= 10 THEN 500 - fee ELSE wallet_used_cents END, cutoff_seconds * 1000
  FROM priced WHERE 1 ON CONFLICT DO NOTHING`;

const paymentStatuses = {prepay: 'prepaid', edit: 'prepaid', withdraw: 'withdrawn', settled: 'settled', cancelled: 'cancelled'};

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

async function readAccount(session, schedule, runId, participant, operationId = null) {
  const roster = session.prepare(snapshotSql).bind(runId, participant);
  if (!participant) return {view: {...payload(await roster.first(), schedule),
    payment: null, paymentRevision: 0, wallet: {balanceCents: 0, entries: []}}};
  const reads = [
    roster,
    session.prepare(`SELECT * FROM pool_test_payments WHERE participant_id = ?1 AND run_id = ?2
      ORDER BY revision DESC LIMIT 1`).bind(participant, runId),
    session.prepare(`SELECT COALESCE(SUM(wallet_delta_cents), 0) AS balance,
      EXISTS(SELECT 1 FROM pool_test_payments p WHERE ${duePayments}) AS due
      FROM pool_test_payments WHERE participant_id = ?1`).bind(participant),
    session.prepare(`SELECT service_day AS day, kind, wallet_delta_cents AS deltaCents, created_at AS createdAt
      FROM pool_test_payments WHERE participant_id = ?1 AND wallet_delta_cents <> 0 ORDER BY id DESC LIMIT 30`).bind(participant)
  ];
  if (operationId) reads.push(session.prepare(`SELECT request_fingerprint FROM pool_test_payments
    WHERE participant_id = ?1 AND operation_id = ?2`).bind(participant, operationId));
  let rows = await session.batch(reads);
  if (rows[2].results[0].due) {
    rows = (await session.batch([session.prepare(settleSql).bind(participant), ...reads])).slice(1);
  }
  const record = rows[1].results[0];
  return {
    view: {...payload(rows[0].results[0], schedule), payment: paymentDetails(record),
      paymentRevision: record?.revision || 0,
      wallet: {balanceCents: rows[2].results[0].balance, entries: rows[3].results}},
    fingerprint: rows[4]?.results[0]?.request_fingerprint
  };
}

function validAuthorization(auth) {
  return auth && auth.mode === 'test' && typeof auth.operationId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(auth.operationId) &&
    Number.isSafeInteger(auth.revision) && auth.revision >= 0 && typeof auth.useBalance === 'boolean' &&
    Number.isSafeInteger(auth.maxExternalCents) && auth.maxExternalCents >= 0;
}

function quotePayment(method, input, view) {
  const previous = view.payment?.status === 'prepaid' ? view.payment : null;
  const oldWallet = previous?.walletUsedCents || 0;
  const oldExternal = previous?.externalPaidCents || 0;
  if (method === 'DELETE') {
    return {kind: 'withdraw', food: previous?.foodCents || 0, walletUsed: oldWallet, external: oldExternal,
      credit: oldWallet, externalRefund: oldExternal, fee: 0, walletDelta: oldWallet, extraExternal: 0};
  }
  const food = input.quantities.reduce((sum, quantity, i) => sum + quantity * PoolMenu[i][2], 0);
  const difference = food + 500 - oldExternal - oldWallet;
  const externalRefund = Math.min(oldExternal, Math.max(0, -difference));
  const credit = Math.max(0, -difference - externalRefund);
  const walletDebit = input.payment.useBalance ? Math.min(view.wallet.balanceCents, Math.max(0, difference)) : 0;
  const extraExternal = Math.max(0, difference) - walletDebit;
  return {kind: previous ? 'edit' : 'prepay', food, walletUsed: oldWallet + walletDebit - credit,
    external: oldExternal + extraExternal - externalRefund, credit, externalRefund, fee: null,
    walletDelta: credit - walletDebit, extraExternal};
}

const writePaymentSql = `
  INSERT INTO pool_test_payments (${paymentColumns})
  SELECT ?1, ?2, ?3, ?4, ?5 + 1, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, unixepoch('now') * 1000
  WHERE unixepoch('now') < ?4 AND
    (SELECT COALESCE(MAX(revision), 0) FROM pool_test_payments WHERE participant_id = ?1 AND run_id = ?2) = ?5 AND
    (?17 IS NULL OR (SELECT COALESCE(SUM(wallet_delta_cents), 0) FROM pool_test_payments WHERE participant_id = ?1) = ?17)
  ON CONFLICT DO NOTHING`;

const ownsAttempt = `EXISTS (SELECT 1 FROM pool_test_payments WHERE participant_id = ?2 AND operation_id = ?3 AND attempt_id = ?4)`;

async function changePayment(session, method, input, schedule, runId, participant) {
  const auth = input.payment;
  const changed = () => asJson({error: 'payment_changed'}, 409);
  const closed = () => asJson({error: 'cutoff_reached'}, 409);
  const operationId = auth.operationId.toLowerCase();
  const fingerprint = JSON.stringify([method, schedule.day, input.quantities ?? null, input.stop ?? null,
    auth.revision, auth.useBalance, auth.maxExternalCents]);
  const before = await readAccount(session, schedule, runId, participant, operationId);
  if (before.fingerprint !== undefined) return before.fingerprint === fingerprint ? asJson(before.view) : changed();
  if (before.view.phase !== 'open') return closed();
  if (auth.revision !== before.view.paymentRevision) return changed();
  if (method === 'DELETE' && !before.view.joined) return changed();
  const quote = quotePayment(method, input, before.view);
  if (quote.extraExternal > auth.maxExternalCents) return changed();
  // A new server nonce binds the roster write to this particular successful insert.
  // Replaying an old operation, even after withdrawal/rejoin, cannot restore an old basket.
  const attempt = crypto.randomUUID();
  const journal = session.prepare(writePaymentSql).bind(participant, runId, schedule.day, schedule.cutoffAt / 1000,
    auth.revision, operationId, fingerprint, attempt, quote.kind, quote.food, quote.walletUsed, quote.external,
    quote.credit, quote.externalRefund, quote.fee, quote.walletDelta, auth.useBalance ? before.view.wallet.balanceCents : null);
  const roster = method === 'DELETE'
    ? session.prepare(`DELETE FROM pool_participation WHERE run_id = ?1 AND participant_id = ?2 AND ${ownsAttempt}`)
      .bind(runId, participant, operationId, attempt)
    : session.prepare(`INSERT INTO pool_participation (run_id, participant_id, quantities, pickup_stop)
        SELECT ?1, ?2, ?5, ?6 WHERE ${ownsAttempt}
        ON CONFLICT (run_id, participant_id) DO UPDATE SET quantities = excluded.quantities, pickup_stop = excluded.pickup_stop`)
      .bind(runId, participant, operationId, attempt, JSON.stringify(input.quantities), input.stop);
  await session.batch([journal, roster]);
  const after = await readAccount(session, schedule, runId, participant, operationId);
  if (after.fingerprint === fingerprint) return asJson(after.view);
  return after.view.phase === 'open' ? changed() : closed();
}

async function leaveUnpaid(session, schedule, runId, participant) {
  const before = await readAccount(session, schedule, runId, participant);
  if (before.view.phase !== 'open') return asJson({error: 'cutoff_reached'}, 409);
  if (before.view.payment?.status === 'prepaid') return asJson({error: 'payment_confirmation_required'}, 428);
  const result = await session.prepare(`DELETE FROM pool_participation WHERE run_id = ?1 AND participant_id = ?2
    AND unixepoch('now') < ?3 AND NOT EXISTS
    (SELECT 1 FROM pool_test_payments WHERE run_id = ?1 AND participant_id = ?2)`).bind(runId, participant, schedule.cutoffAt / 1000).run();
  const after = await readAccount(session, schedule, runId, participant);
  if (after.view.payment?.status === 'prepaid') return asJson({error: 'payment_confirmation_required'}, 428);
  if (!result.meta.changes && after.view.phase !== 'open') return asJson({error: 'cutoff_reached'}, 409);
  return asJson(after.view);
}
