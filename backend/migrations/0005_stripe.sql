-- A checkout is a quoted basket change waiting for its card payment.
CREATE TABLE checkouts (
    id TEXT PRIMARY KEY,
    participant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    service_day TEXT NOT NULL,
    request_json TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    payment_intent_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'committed', 'rejected')),
    created_at INTEGER NOT NULL
);
CREATE INDEX checkouts_by_user ON checkouts(participant_id, created_at);

-- Card money received per run, so refunds go back to the original PaymentIntents.
CREATE TABLE card_payments (
    payment_intent_id TEXT PRIMARY KEY,
    participant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    refunded_cents INTEGER NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0 AND refunded_cents <= amount_cents),
    created_at INTEGER NOT NULL
);
CREATE INDEX card_payments_by_run ON card_payments(participant_id, run_id);

-- One refund job per journal row that returns money to the card.
CREATE TABLE refund_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_id INTEGER UNIQUE,
    participant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX refund_jobs_pending ON refund_jobs(status, id);
