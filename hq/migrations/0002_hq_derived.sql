-- Derived state. Nothing here is stored anywhere.

CREATE VIEW v_lead_state AS
WITH last_note AS (
  SELECT lead_id, max(at) AS at FROM notes GROUP BY lead_id
),
last_event AS (
  SELECT lead_id, max(occurred_at) AS at FROM events WHERE lead_id IS NOT NULL GROUP BY lead_id
),
mail AS (
  SELECT t.lead_id,
         max(CASE WHEN m.direction = 'out' THEN m.sent_at END) AS last_out_at,
         max(CASE WHEN m.direction = 'in'  THEN m.sent_at END) AS last_in_at
  FROM messages m JOIN threads t ON t.id = m.thread_id
  WHERE t.lead_id IS NOT NULL GROUP BY t.lead_id
),
-- Furthest stage ever reached, from the stage.set log rather than a column,
-- so moving a card back to Paused doesn't erase that it once signed.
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
  max(l.created_at, COALESCE(n.at, ''), COALESCE(e.at, ''), COALESCE(mo.last_out_at, ''), COALESCE(mo.last_in_at, '')) AS updated_at,
  mo.last_out_at,
  mo.last_in_at,
  CAST(julianday('now') - julianday(
    max(l.created_at, COALESCE(n.at, ''), COALESCE(e.at, ''), COALESCE(mo.last_out_at, ''), COALESCE(mo.last_in_at, ''))
  ) AS INTEGER) AS days_quiet,
  CASE WHEN mo.last_out_at IS NOT NULL AND (mo.last_in_at IS NULL OR mo.last_out_at > mo.last_in_at)
       THEN 1 ELSE 0 END AS awaiting_reply
FROM leads l
JOIN stage_rank sr   ON sr.stage = l.stage
LEFT JOIN last_note n  ON n.lead_id = l.id
LEFT JOIN last_event e ON e.lead_id = l.id
LEFT JOIN mail mo      ON mo.lead_id = l.id
LEFT JOIN far f        ON f.lead_id = l.id;

-- What wants attention. The board applies its own thresholds client-side for
-- the Today strip; this is the server's view of the same question, and what
-- a digest or a scheduled nudge should read.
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
WHERE closed_at IS NULL AND awaiting_reply = 1;
