-- Outcome measurement.
--
-- The proposal already specifies everything: each target's baseline, target,
-- unit, bonus and the source the number comes from, with three monthly
-- readings and a score at month three. What was missing is the place those
-- readings live.
--
-- They cannot live in the proposal. Once issued, the proposal body is the
-- frozen agreement, and writing a measurement into it either breaks that or
-- forks it into a version the client never saw. So: the agreement is frozen,
-- and measurements are events against a copy of its terms taken at the moment
-- it was signed.

CREATE TABLE scorecards (
  id                  TEXT PRIMARY KEY,
  lead_id             TEXT NOT NULL REFERENCES leads(id),
  document_id         TEXT NOT NULL REFERENCES documents(id),
  document_version_id TEXT NOT NULL REFERENCES document_versions(id),
  handoff_date        TEXT,                    -- YYYY-MM-DD; the clock starts here
  review_days         INTEGER NOT NULL DEFAULT 90,
  fixed_cents         INTEGER NOT NULL DEFAULT 0,
  max_bonus_cents     INTEGER NOT NULL DEFAULT 0,
  closed_at           TEXT,                    -- set when the review has been scored
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
-- One scorecard per issued version: re-issuing the same version is a no-op.
CREATE UNIQUE INDEX scorecards_version ON scorecards(document_version_id);
CREATE INDEX scorecards_lead ON scorecards(lead_id);

-- Copied from the frozen version at issue, so the terms being measured can
-- never drift from the terms that were agreed.
CREATE TABLE scorecard_targets (
  id           TEXT PRIMARY KEY,
  scorecard_id TEXT NOT NULL REFERENCES scorecards(id),
  position     INTEGER NOT NULL,               -- its index in the signed proposal
  label        TEXT NOT NULL,
  short        TEXT,
  unit         TEXT,
  kind         TEXT NOT NULL CHECK (kind IN ('number','done')),
  baseline     REAL,
  target       REAL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  source       TEXT,                           -- where the number comes from
  plan         TEXT
);
CREATE UNIQUE INDEX scorecard_targets_position ON scorecard_targets(scorecard_id, position);

-- Append-only, like every other record of something that happened. A wrong
-- number is corrected by a later reading for the same period, not by an edit:
-- latest wins, and the earlier one stays visible.
CREATE TABLE readings (
  id          TEXT PRIMARY KEY,
  target_id   TEXT NOT NULL REFERENCES scorecard_targets(id),
  period      INTEGER NOT NULL CHECK (period IN (1,2,3)),
  value       REAL,
  done        INTEGER,
  note        TEXT,
  recorded_by TEXT,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX readings_target ON readings(target_id, period, recorded_at);
CREATE TRIGGER readings_no_update BEFORE UPDATE ON readings
BEGIN SELECT RAISE(ABORT, 'readings are append-only: record a correction instead'); END;
CREATE TRIGGER readings_no_delete BEFORE DELETE ON readings
BEGIN SELECT RAISE(ABORT, 'readings are append-only: record a correction instead'); END;

-- The reading that counts for each period: exactly one row per target and
-- period. Ties are broken by insertion order, because two corrections in the
-- same second are otherwise both "latest" and the answer becomes whichever
-- the query happened to return first.
CREATE VIEW v_reading_latest AS
SELECT r.*
FROM readings r
WHERE r.rowid = (
  SELECT x.rowid FROM readings x
  WHERE x.target_id = r.target_id AND x.period = r.period
  ORDER BY x.recorded_at DESC, x.rowid DESC
  LIMIT 1
);

-- When each period is due, and whether anything has been recorded for it.
-- Scoring deliberately happens in hq/lib/proposals.js and nowhere else; this
-- view answers "is a number missing", not "did they hit it".
CREATE VIEW v_reading_due AS
SELECT
  s.id            AS scorecard_id,
  s.lead_id,
  p.period,
  date(s.handoff_date, '+' || (30 * p.period) || ' days') AS due_on,
  date(s.handoff_date, '+' || s.review_days || ' days')   AS review_on,
  count(t.id)     AS targets,
  count(l.id)     AS recorded
FROM scorecards s
JOIN (SELECT 1 AS period UNION SELECT 2 UNION SELECT 3) p
JOIN scorecard_targets t ON t.scorecard_id = s.id
LEFT JOIN v_reading_latest l ON l.target_id = t.id AND l.period = p.period
WHERE s.handoff_date IS NOT NULL AND s.closed_at IS NULL
GROUP BY s.id, p.period;

-- D1 sets SQLITE_LIMIT_COMPOUND_SELECT to 5, where stock SQLite allows 500.
-- The five-branch version in 0004 was already at the ceiling, and adding
-- reading_due makes six, which fails to apply with "too many terms in
-- compound SELECT". So the lead-based reasons move into a view of their own
-- and the top level unions three things instead of six. A view in a FROM
-- clause is a subquery rather than a compound term, so each statement here
-- stays well under the limit. Do not merge these back into one SELECT.

DROP VIEW IF EXISTS v_attention;

CREATE VIEW v_attention_leads AS
SELECT 'due' AS reason, id AS lead_id, business, name, next_step AS detail,
       CAST(julianday('now') - julianday(due_date) AS INTEGER) AS age_days
FROM v_lead_state
WHERE closed_at IS NULL AND stage NOT IN ('nofit','paused','alumni')
  AND due_date IS NOT NULL AND due_date <= date('now')
UNION ALL
SELECT 'brief_to_review', id, business, name, 'brief ' || COALESCE(brief_id, '') || ' not sent',
       CAST(julianday('now') - julianday(created_at) AS INTEGER)
FROM v_lead_state WHERE brief_status = 'pending'
UNION ALL
SELECT 'going_quiet', id, business, name, 'no contact in ' || days_quiet || ' days', days_quiet
FROM v_lead_state
WHERE closed_at IS NULL AND stage NOT IN ('nofit','paused','alumni') AND days_quiet >= 14
UNION ALL
SELECT 'awaiting_reply', id, business, name, 'we spoke last on ' || substr(last_out_at, 1, 10),
       CAST(julianday('now') - julianday(last_out_at) AS INTEGER)
FROM v_lead_state
WHERE closed_at IS NULL AND awaiting_reply = 1;

CREATE VIEW v_attention AS
SELECT reason, lead_id, business, name, detail, age_days FROM v_attention_leads
UNION ALL
-- Mail that matched nobody. Triage, rather than guessing it onto the wrong lead.
SELECT 'unassigned_mail', NULL, NULL, NULL,
       'thread "' || COALESCE(t.subject, '(no subject)') || '" matches no lead',
       CAST(julianday('now') - julianday(t.last_message_at) AS INTEGER)
FROM threads t WHERE t.lead_id IS NULL
UNION ALL
-- The actual failure mode of outcome pricing is not bad measurement, it is
-- nobody asking. So a period that is due with nothing recorded is a thing to
-- do, on the same screen as everything else.
SELECT 'reading_due', d.lead_id, l.business, l.name,
       'month ' || d.period || ' readings due ' || d.due_on
         || ' (' || d.recorded || ' of ' || d.targets || ' in)',
       CAST(julianday('now') - julianday(d.due_on) AS INTEGER)
FROM v_reading_due d
JOIN leads l ON l.id = d.lead_id
WHERE d.due_on <= date('now') AND d.recorded < d.targets;
