-- 056: Packing for this room — what one thread brings in.
--
-- A thread can leave some of the house's per-message context at home (the
-- cycle, the house stickers, where we left off...). Stored as JSON on the
-- thread, holding only what differs from the house: {"hooks": {"Life status":
-- "home"}}. NULL means the room packs exactly what the house packs, so nothing
-- changes until the owner opens the menu. "duplicate column" means it ran.
ALTER TABLE threads ADD COLUMN packing TEXT DEFAULT NULL;
