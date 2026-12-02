-- Triage needs a third answer.
--
-- Until now a thread left triage one way: by becoming a lead. That is wrong
-- for the mail that is not business at all — a vendor pitch, a newsletter, a
-- wrong number — because v_attention lists every unassigned thread, so a
-- thread you have already judged goes on asking to be judged.
--
-- Note what this is NOT for. Declining a real prospect is a lead at stage
-- 'nofit', not a dismissal: the record is the point, so that the same person
-- writing again in March arrives with the history of having been told no.
-- Dismissal is for mail that should never have been in the CRM.
--
-- Kept rather than deleted, with who and when, because "this was decided" is
-- itself worth knowing, and because the thread id is Gmail's — the mail is
-- still in the mailbox either way.

ALTER TABLE threads ADD COLUMN dismissed_at TEXT;
ALTER TABLE threads ADD COLUMN dismissed_by TEXT;

CREATE INDEX threads_triage ON threads(lead_id, dismissed_at);

-- Same shape as 0008, one clause wider. Still three terms at the top and four
-- inside: D1 caps compound SELECT at 5 (see the note in 0008_scorecard.sql).
DROP VIEW v_attention;

CREATE VIEW v_attention AS
SELECT reason, lead_id, business, name, detail, age_days FROM v_attention_leads
UNION ALL
-- Mail that matched nobody and has not been dismissed. Triage, rather than
-- guessing it onto the wrong lead.
SELECT 'unassigned_mail', NULL, NULL, NULL,
       'thread "' || COALESCE(t.subject, '(no subject)') || '" matches no lead',
       CAST(julianday('now') - julianday(t.last_message_at) AS INTEGER)
FROM threads t WHERE t.lead_id IS NULL AND t.dismissed_at IS NULL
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
