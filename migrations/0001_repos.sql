CREATE TABLE repos (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  added_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX repos_identity ON repos (owner, name, ref, path);
