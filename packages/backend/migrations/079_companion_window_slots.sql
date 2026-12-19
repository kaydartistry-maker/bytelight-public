-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 079: window clips by time of day. Four optional clips, one per slot of the
-- phone's local day; the 078 window_url stays as the "any time" backup.
-- Each holds an /api/files address only, like window_url. Nullable: an empty
-- slot falls back to window_url, then to the photo. The avatar is never written.
--
-- init.ts runs each ALTER on its own and treats "duplicate column" as done,
-- so this runs safely on every start.
ALTER TABLE companions ADD COLUMN window_morning_url TEXT;
ALTER TABLE companions ADD COLUMN window_afternoon_url TEXT;
ALTER TABLE companions ADD COLUMN window_evening_url TEXT;
ALTER TABLE companions ADD COLUMN window_latenight_url TEXT;
