-- APNs device tokens for arrival notices.
CREATE TABLE devices (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
    updated_at INTEGER NOT NULL
);
CREATE INDEX devices_by_user ON devices(user_id);
