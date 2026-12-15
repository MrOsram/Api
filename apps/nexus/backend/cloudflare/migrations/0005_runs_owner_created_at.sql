-- Account-scoped run history is queried by owner and newest-first.
CREATE INDEX IF NOT EXISTS idx_runs_owner_created_at ON runs(owner_id, created_at DESC);
