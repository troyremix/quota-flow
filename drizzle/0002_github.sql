CREATE TABLE github_catalogs (
  scope TEXT PRIMARY KEY NOT NULL,
  refreshed INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE github_apps (
  owner TEXT PRIMARY KEY NOT NULL,
  nonce TEXT NOT NULL DEFAULT '',
  expires INTEGER NOT NULL DEFAULT 0,
  slug TEXT NOT NULL DEFAULT '',
  sealed TEXT NOT NULL DEFAULT ''
);
