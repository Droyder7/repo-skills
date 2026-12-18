UPDATE repos SET owner = LOWER(owner), name = LOWER(name);
DROP INDEX IF EXISTS repos_identity;
CREATE UNIQUE INDEX repos_identity ON repos (owner COLLATE NOCASE, name COLLATE NOCASE, ref, path);
