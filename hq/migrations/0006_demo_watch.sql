-- Demo Watch.
--
-- The demos sit behind Cloudflare Access, so the authoritative record of who
-- looked at what is already being written — by the thing standing in front of
-- them. This pulls it in and puts it beside the lead.
--
-- One honest limitation, carried in the data rather than hidden: these are
-- *authentication* events, not page views. Access logs a login when a session
-- starts, not every visit inside it, so three opens in one afternoon may be a
-- single row. The signal is "came back on another day", not "viewed 7 times".

CREATE TABLE access_apps (
  id         TEXT PRIMARY KEY,
  app_uid    TEXT NOT NULL,          -- Cloudflare's app id, as the logs give it
  app_domain TEXT,
  name       TEXT NOT NULL,          -- what to call it on the board: "Roast Desk"
  build_slug TEXT,                   -- ties to a Kernel Lab build
  internal   INTEGER NOT NULL DEFAULT 0,   -- 1 = ours; never counted as prospect interest
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX access_apps_uid ON access_apps(app_uid);

CREATE TABLE access_events (
  id         TEXT PRIMARY KEY,
  app_uid    TEXT NOT NULL,
  app_domain TEXT,
  email      TEXT NOT NULL,
  allowed    INTEGER NOT NULL,
  action     TEXT,                   -- login | logout
  ip_address TEXT,
  ray_id     TEXT,
  team       INTEGER NOT NULL DEFAULT 0,   -- 1 = one of ours looking at our own demo
  lead_id    TEXT REFERENCES leads(id),
  person_id  TEXT REFERENCES people(id),
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
-- The logs carry no id of their own, so this is the natural key. A re-pull of
-- an overlapping window writes nothing.
CREATE UNIQUE INDEX access_events_once ON access_events(email, app_uid, occurred_at, COALESCE(ray_id, ''));
CREATE INDEX access_events_lead ON access_events(lead_id, occurred_at);
CREATE INDEX access_events_time ON access_events(occurred_at);

-- Who looked at what, and whether we have followed up since. The last column
-- is the one that changes a Monday morning.
CREATE VIEW v_demo_watch AS
SELECT
  e.email,
  e.app_uid,
  COALESCE(a.name, e.app_domain, e.app_uid) AS app,
  a.build_slug,
  e.lead_id,
  l.business,
  l.name AS contact,
  l.stage,
  count(*)                       AS opens,
  count(DISTINCT substr(e.occurred_at, 1, 10)) AS days,
  min(e.occurred_at)             AS first_open,
  max(e.occurred_at)             AS last_open,
  CAST(julianday('now') - julianday(max(e.occurred_at)) AS INTEGER) AS days_since,
  CASE WHEN l.id IS NULL THEN NULL
       WHEN s.last_out_at IS NOT NULL AND s.last_out_at > max(e.occurred_at) THEN 0
       ELSE 1 END                 AS unfollowed
FROM access_events e
LEFT JOIN access_apps a ON a.app_uid = e.app_uid
LEFT JOIN leads l       ON l.id = e.lead_id
LEFT JOIN v_lead_state s ON s.id = e.lead_id
WHERE e.allowed = 1 AND COALESCE(a.internal, 0) = 0 AND e.team = 0
GROUP BY e.email, e.app_uid;
