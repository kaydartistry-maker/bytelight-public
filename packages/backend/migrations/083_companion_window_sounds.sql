-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 083: a sound for each Window clip. One per clip column (078 window_url and
-- the four 079 time-of-day slots), attached from a finished Studio sound with
-- "Use sound → Attach to Window". Each holds an /api/files address only (the
-- house's own copy, so deleting it from the gallery leaves the Window alone).
-- Nullable: a clip with no sound of its own plays the any-time sound, else
-- plays silent, as before.
--
-- init.ts runs each ALTER on its own and treats "duplicate column" as done,
-- so this runs safely on every start.
ALTER TABLE companions ADD COLUMN window_sound_url TEXT;
ALTER TABLE companions ADD COLUMN window_morning_sound_url TEXT;
ALTER TABLE companions ADD COLUMN window_afternoon_sound_url TEXT;
ALTER TABLE companions ADD COLUMN window_evening_sound_url TEXT;
ALTER TABLE companions ADD COLUMN window_latenight_sound_url TEXT;
