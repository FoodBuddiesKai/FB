-- Real money replaces the reference "test tender": keep the tested journal shape, rename it.
ALTER TABLE pool_test_payments RENAME TO pool_payments;
DROP INDEX IF EXISTS pool_test_wallet_recent;
CREATE INDEX pool_wallet_recent ON pool_payments(participant_id, id);
CREATE INDEX pool_payments_due ON pool_payments(cutoff_seconds, kind);

CREATE TABLE users (
    id TEXT PRIMARY KEY,
    apple_sub TEXT UNIQUE,
    dev_login TEXT UNIQUE,
    nickname TEXT NOT NULL DEFAULT '',
    avatar_key TEXT,
    outfit TEXT NOT NULL DEFAULT 'classic' CHECK (outfit IN ('classic', 'sprout', 'chef')),
    terms_accepted_at INTEGER,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_by_user ON sessions(user_id);
