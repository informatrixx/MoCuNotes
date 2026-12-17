CREATE TABLE attachments (
    id TEXT PRIMARY KEY, area_id TEXT NOT NULL REFERENCES areas(id),
    entry_id TEXT REFERENCES entries(id), actor TEXT NOT NULL,
    name TEXT NOT NULL, size INTEGER NOT NULL, digest TEXT NOT NULL,
    preview INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('uploading','ready','attached','removed')),
    removed_at TEXT
);
CREATE INDEX attachments_entry ON attachments(entry_id,state);
CREATE TABLE storage_backups (object_key TEXT PRIMARY KEY, started_at TEXT NOT NULL);
