-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- Durable idempotency key for client-originated messages. The column is added
-- defensively by initDb because SQLite has no ADD COLUMN IF NOT EXISTS.
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_id
  ON messages(client_id) WHERE client_id IS NOT NULL;
