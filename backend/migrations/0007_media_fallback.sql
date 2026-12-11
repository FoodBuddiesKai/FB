-- Photo storage when no R2 bucket is bound (R2 needs to be enabled in the Cloudflare dashboard).
CREATE TABLE media (
    key TEXT PRIMARY KEY,
    bytes BLOB NOT NULL,
    created_at INTEGER NOT NULL
);
