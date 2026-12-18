CREATE TABLE repo_sync (
  repo_id TEXT PRIMARY KEY NOT NULL,
  commit_sha TEXT NOT NULL DEFAULT '',
  authenticated INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER,
  checked_at INTEGER,
  last_error TEXT
);

CREATE TABLE skills (
  id TEXT PRIMARY KEY NOT NULL,
  repo_id TEXT NOT NULL,
  dir TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  skipped_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX skills_repo ON skills (repo_id);
