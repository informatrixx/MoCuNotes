CREATE TABLE area_requests (
    token_id TEXT NOT NULL REFERENCES tokens(id) ON DELETE CASCADE,
    request_key TEXT NOT NULL,
    name TEXT NOT NULL,
    area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
    PRIMARY KEY (token_id,request_key)
);
