CREATE TABLE pool_test_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    participant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    service_day TEXT NOT NULL,
    cutoff_seconds INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    operation_id TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    attempt_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('prepay', 'edit', 'withdraw', 'settled', 'cancelled')),
    food_cents INTEGER NOT NULL CHECK (food_cents >= 0),
    wallet_used_cents INTEGER NOT NULL CHECK (wallet_used_cents >= 0),
    external_paid_cents INTEGER NOT NULL CHECK (external_paid_cents >= 0),
    credit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
    external_refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (external_refund_cents >= 0),
    final_fee_cents INTEGER CHECK (final_fee_cents BETWEEN 0 AND 500),
    wallet_delta_cents INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (participant_id, operation_id),
    UNIQUE (participant_id, run_id, revision)
);
--> statement-breakpoint
CREATE INDEX pool_test_wallet_recent ON pool_test_payments(participant_id, id);
