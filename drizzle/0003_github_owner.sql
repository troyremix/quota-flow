-- Pin this single-owner site's existing identity entirely inside D1.
-- No browser can claim ownership, even after a device is disconnected.
CREATE TABLE github_owner (
  slot INTEGER PRIMARY KEY CHECK(slot = 1),
  owner TEXT UNIQUE NOT NULL
);
--> statement-breakpoint
INSERT INTO github_owner (slot, owner)
SELECT 1, MIN(owner) FROM quota_feeds
HAVING COUNT(*) = 1 AND MIN(received_at) > 0;
