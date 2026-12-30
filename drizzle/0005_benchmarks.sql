-- Shared public results. No account, prompt, subscription or device keys.
CREATE TABLE benchmark_cache (
  category TEXT PRIMARY KEY,
  retry_at INTEGER NOT NULL,
  snapshot TEXT
);
