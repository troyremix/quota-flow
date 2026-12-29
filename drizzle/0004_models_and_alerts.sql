-- Shared cache contains public release announcements only.
CREATE TABLE model_announcements (
  provider TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL,
  items TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
-- One encrypted push channel per browser installation. Device preferences
-- are independent of the cross-device quota ledger and exported backups.
CREATE TABLE notification_devices (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  subscription TEXT NOT NULL,
  preferences TEXT NOT NULL,
  seen TEXT NOT NULL DEFAULT '[]',
  tested_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id),
  UNIQUE(subscription)
);
