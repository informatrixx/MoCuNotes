CREATE TABLE users (
    id TEXT PRIMARY KEY, issuer TEXT NOT NULL, subject TEXT NOT NULL,
    name TEXT NOT NULL, email TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 0, admin INTEGER NOT NULL DEFAULT 0,
    UNIQUE (issuer, subject)
);
CREATE TABLE areas (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL
);
CREATE TABLE memberships (
    area_id TEXT NOT NULL REFERENCES areas(id), user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('reader','editor')),
    PRIMARY KEY (area_id,user_id)
);
CREATE TABLE calendars (
    id TEXT PRIMARY KEY, area_id TEXT NOT NULL REFERENCES areas(id),
    name TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
    UNIQUE (area_id,id)
);
CREATE TABLE entries (
    id TEXT PRIMARY KEY, area_id TEXT NOT NULL REFERENCES areas(id), calendar_id TEXT,
    type TEXT NOT NULL CHECK (type IN ('note','task','event','birthday')),
    title TEXT NOT NULL, data TEXT NOT NULL, search_text TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, ical_uid TEXT,
    FOREIGN KEY (area_id,calendar_id) REFERENCES calendars(area_id,id),
    UNIQUE (calendar_id,ical_uid)
);
CREATE INDEX entries_area ON entries(area_id,archived,type,updated_at,id);
CREATE INDEX memberships_user ON memberships(user_id,area_id);
CREATE TABLE tokens (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), digest TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, can_write INTEGER NOT NULL, expires_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE requests (
    actor TEXT NOT NULL, area_id TEXT NOT NULL REFERENCES areas(id), request_key TEXT NOT NULL,
    digest TEXT NOT NULL, entry_id TEXT NOT NULL REFERENCES entries(id),
    created_at TEXT NOT NULL, PRIMARY KEY (actor,area_id,request_key)
);
CREATE TABLE audit (
    id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, actor TEXT NOT NULL, channel TEXT NOT NULL,
    action TEXT NOT NULL, resource_id TEXT NOT NULL
);
