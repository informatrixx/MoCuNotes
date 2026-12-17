ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX users_username ON users(username) WHERE username IS NOT NULL;

CREATE TABLE password_links (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    digest TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL
);

CREATE TABLE auth_attempts (
    bucket TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL
);
CREATE INDEX auth_attempts_started ON auth_attempts(started_at);
