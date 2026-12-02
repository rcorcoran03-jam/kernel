-- The funnel, in D1.
--
-- Deliberately not Analytics Engine: at a studio site's volume one row per
-- visit is nothing, and keeping it in D1 means the funnel joins to leads,
-- briefs and Access opens in the same query language as everything else.
-- Analytics Engine is the move if per-visit rows ever stop being free.
--
-- What is stored is deliberately thin: a first-party id, the path, the
-- referrer, the campaign tags and a country. No IP, no fingerprint, no
-- third-party script.

CREATE TABLE visits (
  id           TEXT PRIMARY KEY,
  visitor      TEXT NOT NULL,        -- random id in a first-party cookie
  path         TEXT NOT NULL,
  build_slug   TEXT,                 -- when the path is one of the builds
  referrer     TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  utm_content  TEXT,
  utm_term     TEXT,
  country      TEXT,
  bot          TEXT,                 -- reason, when it looks automated
  occurred_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX visits_visitor ON visits(visitor, occurred_at);
CREATE INDEX visits_time ON visits(occurred_at);
CREATE INDEX visits_build ON visits(build_slug);

-- The join that makes the funnel end-to-end: the scan posts from the same
-- browser, so its cookie arrives with the submission and the lead carries the
-- visitor it came from. No client-side plumbing, no id in a form field.
ALTER TABLE leads ADD COLUMN visitor TEXT;
CREATE INDEX leads_visitor ON leads(visitor);

-- First touch per visitor: where they came from before they were anybody.
CREATE VIEW v_first_touch AS
SELECT v.visitor,
       min(v.occurred_at) AS first_seen,
       (SELECT path FROM visits x WHERE x.visitor = v.visitor AND x.bot IS NULL
         ORDER BY x.occurred_at LIMIT 1) AS landed_on,
       (SELECT COALESCE(x.utm_source, CASE WHEN x.referrer IS NULL OR x.referrer = '' THEN 'direct' ELSE 'referral' END)
          FROM visits x WHERE x.visitor = v.visitor AND x.bot IS NULL
         ORDER BY x.occurred_at LIMIT 1) AS source,
       (SELECT x.utm_campaign FROM visits x WHERE x.visitor = v.visitor AND x.bot IS NULL
         ORDER BY x.occurred_at LIMIT 1) AS campaign,
       (SELECT x.referrer FROM visits x WHERE x.visitor = v.visitor AND x.bot IS NULL
         ORDER BY x.occurred_at LIMIT 1) AS referrer
FROM visits v
WHERE v.bot IS NULL
GROUP BY v.visitor;

-- The funnel, by where people came from. Each step is a count of distinct
-- visitors or leads, so one enthusiastic refresher cannot move it.
CREATE VIEW v_funnel AS
SELECT
  f.source,
  count(DISTINCT f.visitor) AS visitors,
  count(DISTINCT CASE WHEN b.visitor IS NOT NULL THEN f.visitor END) AS saw_a_build,
  count(DISTINCT l.id) AS leads,
  count(DISTINCT CASE WHEN l.brief_status = 'sent' THEN l.id END) AS briefs_sent,
  count(DISTINCT CASE WHEN o.lead_id IS NOT NULL THEN l.id END) AS opened_a_demo,
  count(DISTINCT CASE WHEN sr.rank >= 5 THEN l.id END) AS signed
FROM v_first_touch f
LEFT JOIN (SELECT DISTINCT visitor FROM visits WHERE build_slug IS NOT NULL AND bot IS NULL) b
       ON b.visitor = f.visitor
LEFT JOIN leads l ON l.visitor = f.visitor
LEFT JOIN stage_rank sr ON sr.stage = l.stage
LEFT JOIN (SELECT DISTINCT lead_id FROM access_events WHERE lead_id IS NOT NULL AND allowed = 1 AND team = 0) o
       ON o.lead_id = l.id
GROUP BY f.source;
