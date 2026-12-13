CREATE TABLE models (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  adapter TEXT NOT NULL,
  adapter_label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  simulated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE daily_metrics (
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('simulated', 'bundles')),
  data TEXT NOT NULL,
  PRIMARY KEY (model_id, day)
);

CREATE TABLE incidents (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  severity TEXT NOT NULL,
  start_day TEXT NOT NULL,
  resolved_day TEXT,
  data TEXT NOT NULL
);
CREATE INDEX incidents_by_day ON incidents (start_day DESC);

CREATE TABLE bundles (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  key_id TEXT NOT NULL,
  simulated INTEGER NOT NULL,
  trusted INTEGER NOT NULL,
  received_at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX bundles_by_model_day ON bundles (model_id, day);

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE subscriptions (
  paddle_subscription_id TEXT PRIMARY KEY,
  paddle_customer_id TEXT,
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end TEXT,
  last_event_occurred_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  outcome TEXT
);

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
