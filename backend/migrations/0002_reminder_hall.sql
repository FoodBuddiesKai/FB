CREATE TABLE hall_entries (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    campus TEXT NOT NULL,
    run_id TEXT NOT NULL,
    service_day TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('student','admin')),
    operation_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('arrival','reply','message')),
    notice_id TEXT REFERENCES hall_entries(id),
    pickup TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(campus, run_id, service_day, actor_id, operation_id)
);
CREATE INDEX hall_by_run ON hall_entries(campus, run_id, service_day, seq);
