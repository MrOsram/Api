CREATE TABLE IF NOT EXISTS anonymous_workspaces (
  token_hash TEXT PRIMARY KEY,
  workspace_json TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS anonymous_workspaces_created_idx ON anonymous_workspaces(created_at);
