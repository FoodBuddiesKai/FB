CREATE TABLE posts (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id),
    topic TEXT NOT NULL CHECK (topic IN ('meal', 'secondhand')),
    campus TEXT NOT NULL,
    run_id TEXT,
    run_day TEXT,
    body TEXT NOT NULL DEFAULT '',
    product_id TEXT,
    photo_key TEXT,
    operation_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    removed_at INTEGER,
    UNIQUE (author_id, operation_id)
);
CREATE INDEX posts_meal ON posts(topic, campus, run_day, created_at);
CREATE INDEX posts_secondhand ON posts(topic, campus, created_at);
CREATE INDEX posts_by_author ON posts(author_id, created_at);

CREATE TABLE post_items (
    post_id TEXT NOT NULL REFERENCES posts(id),
    item_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK (price_cents BETWEEN 0 AND 99999999),
    photo_key TEXT,
    PRIMARY KEY (post_id, item_id)
);

CREATE TABLE comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id),
    author_id TEXT NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    item_id TEXT,
    item_name TEXT,
    operation_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    removed_at INTEGER,
    UNIQUE (author_id, operation_id)
);
CREATE INDEX comments_by_post ON comments(post_id, created_at);

CREATE TABLE likes (
    user_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, post_id)
);
CREATE INDEX likes_by_post ON likes(post_id);

-- App Store guideline 1.2: users can report content and block abusive users.
CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'hall', 'user')),
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    created_at INTEGER NOT NULL,
    UNIQUE (reporter_id, target_type, target_id)
);

CREATE TABLE blocks (
    user_id TEXT NOT NULL,
    blocked_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, blocked_id)
);

ALTER TABLE hall_entries ADD COLUMN removed_at INTEGER;

ALTER TABLE users ADD COLUMN banned_at INTEGER;
