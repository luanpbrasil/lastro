-- New X-post analyses per connection each UTC day. The IP hash is deleted once the day is over.
CREATE TABLE daily_posts (
  day TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, ip_hash)
) WITHOUT ROWID;

-- What X-post analyses used of the day's budgets, which they may fill only up to POST_BUDGET_SHARE.
ALTER TABLE usage_daily ADD COLUMN post_usd REAL NOT NULL DEFAULT 0;
ALTER TABLE usage_daily ADD COLUMN post_neurons REAL NOT NULL DEFAULT 0;
