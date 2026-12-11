CREATE TABLE pool_participation (
    sequence_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    quantities TEXT NOT NULL,
    pickup_stop INTEGER NOT NULL,
    UNIQUE (run_id, participant_id)
);
