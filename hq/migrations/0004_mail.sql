-- The hello@ mailbox, and the one distinction that makes "going quiet" honest.

CREATE TABLE mailboxes (
  id            TEXT PRIMARY KEY,
  address       TEXT NOT NULL,
  transport     TEXT NOT NULL DEFAULT 'gmail' CHECK (transport IN ('gmail','mock')),
  client_id     TEXT,
  client_secret TEXT,                     -- encrypted (hq/lib/secrets.js)
  refresh_token TEXT,                     -- encrypted
  label_name    TEXT,                     -- the Gmail label the sync is scoped to
  label_id      TEXT,
  cursor        TEXT,                     -- Gmail historyId
  status        TEXT NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new','connected','needs_auth','error')),
  last_error    TEXT,
  last_sync_at  TEXT,
  connect_state TEXT,                     -- one-use CSRF state for the OAuth round trip
  connect_state_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX mailboxes_address ON mailboxes(lower(address));

-- Why a message arrived, when a machine sent it: an out-of-office or a
-- newsletter is not somebody replying, and counting it as one would make a
-- dead lead look alive.
ALTER TABLE messages ADD COLUMN automated TEXT;
ALTER TABLE threads  ADD COLUMN mailbox_id TEXT REFERENCES mailboxes(id);

-- v_lead_state is replaced rather than edited: it now separates "something
-- happened" from "a person was actually in touch".
DROP VIEW v_attention;
DROP VIEW v_lead_state;

CREATE VIEW v_lead_state AS
WITH last_note AS (
  SELECT lead_id, max(at) AS at FROM notes GROUP BY lead_id
),
-- A logged call, a sent brief or a mail note is contact. A note to yourself is
-- work, not contact, so it does not reset the quiet clock.
contact_note AS (
  SELECT lead_id, max(at) AS at FROM notes WHERE kind IN ('call','mail','brief') GROUP BY lead_id
),
last_event AS (
  SELECT lead_id, max(occurred_at) AS at FROM events WHERE lead_id IS NOT NULL GROUP BY lead_id
),
mail AS (
  SELECT t.lead_id,
         max(CASE WHEN m.direction = 'out' THEN m.sent_at END) AS last_out_at,
         max(CASE WHEN m.direction = 'in' AND m.automated IS NULL THEN m.sent_at END) AS last_in_at,
         max(CASE WHEN m.direction = 'in' THEN m.sent_at END) AS last_in_any_at
  FROM messages m JOIN threads t ON t.id = m.thread_id
  WHERE t.lead_id IS NOT NULL
  GROUP BY t.lead_id
),
far AS (
  SELECT e.lead_id, max(r.rank) AS rank
  FROM events e JOIN stage_rank r ON r.stage = json_extract(e.payload_json, '$.stage')
  WHERE e.kind = 'stage.set' AND r.side = 0
  GROUP BY e.lead_id
)
SELECT
  l.*,
  sr.rank  AS stage_rank,
  sr.label AS stage_label,
  COALESCE(
    (SELECT stage FROM stage_rank WHERE rank = max(COALESCE(f.rank, 0), sr.rank) AND side = 0),
    l.stage) AS furthest_stage,
  max(l.created_at, COALESCE(n.at, ''), COALESCE(e.at, ''),
      COALESCE(mo.last_out_at, ''), COALESCE(mo.last_in_any_at, '')) AS updated_at,
  max(l.created_at, COALESCE(cn.at, ''),
      COALESCE(mo.last_out_at, ''), COALESCE(mo.last_in_at, '')) AS last_contact_at,
  mo.last_out_at,
  mo.last_in_at,
  mo.last_in_any_at,
  CAST(julianday('now') - julianday(
    max(l.created_at, COALESCE(cn.at, ''), COALESCE(mo.last_out_at, ''), COALESCE(mo.last_in_at, ''))
  ) AS INTEGER) AS days_quiet,
  CAST(julianday('now') - julianday(mo.last_out_at) AS INTEGER) AS days_since_out,
  CASE WHEN mo.last_out_at IS NOT NULL
        AND (mo.last_in_at IS NULL OR mo.last_out_at > mo.last_in_at)
       THEN 1 ELSE 0 END AS awaiting_reply
FROM leads l
JOIN stage_rank sr        ON sr.stage = l.stage
LEFT JOIN last_note n     ON n.lead_id = l.id
LEFT JOIN contact_note cn ON cn.lead_id = l.id
LEFT JOIN last_event e    ON e.lead_id = l.id
LEFT JOIN mail mo         ON mo.lead_id = l.id
LEFT JOIN far f           ON f.lead_id = l.id;

CREATE VIEW v_attention AS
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
WHERE closed_at IS NULL AND awaiting_reply = 1
UNION ALL
-- Mail that matched nobody. Triage, rather than guessing it onto the wrong lead.
SELECT 'unassigned_mail', NULL, NULL, NULL,
       'thread "' || COALESCE(t.subject, '(no subject)') || '" matches no lead',
       CAST(julianday('now') - julianday(t.last_message_at) AS INTEGER)
FROM threads t WHERE t.lead_id IS NULL;
