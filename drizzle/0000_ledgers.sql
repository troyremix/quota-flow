CREATE TABLE ledgers (
  owner TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL,
  document TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
