-- The prompt bank. One row per prompt.
CREATE TABLE prompts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  -- '1' and '2' are the head-to-head rounds; 'final' is the three-answer final.
  round TEXT NOT NULL CHECK (round IN ('1', '2', 'final')),
  -- 'all' = all ages; '10+' = only when the host allows 10+ prompts.
  tier TEXT NOT NULL CHECK (tier IN ('all', '10+')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- The same prompt can't be added twice (imports skip duplicates).
CREATE UNIQUE INDEX prompts_text ON prompts (lower(text));
CREATE INDEX prompts_pick ON prompts (active, round, tier);
