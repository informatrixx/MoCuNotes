CREATE TABLE calendar_requests (
    token_id TEXT NOT NULL REFERENCES tokens(id) ON DELETE CASCADE,
    area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
    request_key TEXT NOT NULL,
    name TEXT NOT NULL,
    calendar_id TEXT NOT NULL,
    FOREIGN KEY (area_id,calendar_id) REFERENCES calendars(area_id,id) ON DELETE CASCADE,
    PRIMARY KEY (token_id,area_id,request_key)
);
