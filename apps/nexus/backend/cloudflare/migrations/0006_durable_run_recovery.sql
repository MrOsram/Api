-- A stale heartbeat makes interrupted Agent Queue work recoverable.
ALTER TABLE runs ADD COLUMN heartbeat_at TEXT;
CREATE INDEX IF NOT EXISTS idx_runs_status_heartbeat ON runs(status, heartbeat_at);
