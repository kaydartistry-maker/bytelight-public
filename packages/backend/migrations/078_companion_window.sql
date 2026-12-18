-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 078: the window clip — a short muted loop of a companion that plays in the
-- header of his profile card. Only the address is kept here (an /api/files
-- path); the clip itself lives in data/files like every other upload.
-- Nullable: no clip means the card shows his photo exactly as before.
-- The avatar column is never written by this feature.
--
-- Same shape as 026/048: init.ts applies it and treats "duplicate column"
-- as already done, so it runs safely on every start.
ALTER TABLE companions ADD COLUMN window_url TEXT;
