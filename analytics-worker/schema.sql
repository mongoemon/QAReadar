-- One row per (UTC day, anonymous id, tool). INSERT OR IGNORE makes repeats within a day free,
-- so COUNT(DISTINCT id) is "people" and COUNT(*) is "tool opens counted once per person per day".
CREATE TABLE IF NOT EXISTS usage (
  day      TEXT NOT NULL,   -- 'YYYY-MM-DD', UTC, set by the server
  id       TEXT NOT NULL,   -- random id made by the app after opt-in; deleted there on opt-out
  tool     TEXT NOT NULL,   -- markdown | text | json | locator | merge | pdf | curl | youtube
  platform TEXT NOT NULL,   -- Web | Desktop
  version  TEXT NOT NULL,   -- app version, e.g. 1.10.0
  PRIMARY KEY (day, id, tool)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS usage_by_tool ON usage (tool, day);
