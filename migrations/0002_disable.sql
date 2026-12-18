ALTER TABLE repos ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;
CREATE TABLE disabled_skills (
  repo_id TEXT NOT NULL,
  dir TEXT NOT NULL,
  reason TEXT,
  disabled_at INTEGER NOT NULL,
  PRIMARY KEY (repo_id, dir)
);
