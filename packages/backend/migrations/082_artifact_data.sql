-- 082: each artifact's own little saved space (scores, checklists, which door was opened).
-- A page reaches it only through the phone's bridge, only for itself.
CREATE TABLE IF NOT EXISTS artifact_data (
  artifact_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (artifact_id, key)
);
