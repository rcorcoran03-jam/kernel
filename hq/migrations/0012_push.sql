-- Push alerts: the browsers and phones that asked to hear about new leads.
--
-- One row per subscription. The endpoint is the browser's own address at its
-- push service (Apple, Google, Mozilla), unique by construction, so a device
-- that turns alerts on twice updates its row rather than getting two. A push
-- service answering 404 or 410 means the subscription is gone for good, and
-- the row is deleted then; nothing else expires it.
CREATE TABLE push_subscriptions (
  endpoint     TEXT PRIMARY KEY,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  user_email   TEXT,                 -- who turned it on, from Access
  label        TEXT,                 -- "iPhone", "Mac · Chrome": shown in setup
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_ok_at   TEXT,
  last_error   TEXT,
  failures     INTEGER NOT NULL DEFAULT 0
);
