-- Large encrypted snapshots (workspaces, job inputs/results) are split across
-- rows kept well below D1's 2,000,000-byte row limit and reassembled on read.
CREATE TABLE IF NOT EXISTS blob_chunks (
  block_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (block_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS blob_chunks_owner_idx ON blob_chunks(kind, owner_id);
