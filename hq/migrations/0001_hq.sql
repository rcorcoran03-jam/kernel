-- Kernel HQ · the back office behind deploy/hq
--
-- The board already existed as a front end calling /api/hq; this is the store
-- underneath it. Design rule carried over from the Lab builds: no field a
-- human has to remember to update. Anything that can go stale is derived in
-- 0002_hq_derived.sql from facts that arrive on their own — notes, stage
-- moves, mail, proposal versions. Stage itself is stored because dragging a
-- card *is* the act; it is workflow-forced, not maintained by memory.

PRAGMA foreign_keys = ON;

-- Reference data, so the labels on the board and the labels in SQL cannot
-- drift apart. GET /api/hq returns this table as `stages`.
CREATE TABLE stage_rank (
  stage TEXT PRIMARY KEY,
  rank  INTEGER NOT NULL,
  label TEXT NOT NULL,
  side  INTEGER NOT NULL DEFAULT 0   -- 1 = a stopped lane, not part of the ladder
);
INSERT INTO stage_rank (stage, rank, label, side) VALUES
  ('new',         1, 'New',              0),
  ('sent',        2, 'Brief sent',       0),
  ('call',        3, 'Call booked',      0),
  ('negotiation', 4, 'In negotiation',   0),
  ('signed',      5, 'Contract signed',  0),
  ('discovery',   6, 'Discovery',        0),
  ('lab1',        7, 'Lab build one',    0),
  ('lab2',        8, 'Lab build two',    0),
  ('handoff',     9, 'Hand-off',         0),
  ('alumni',     10, 'Alumni',           0),
  ('nofit',       0, 'Not a fit',        1),
  ('paused',      0, 'Paused',           1);

-- Kept from the phase 0 spine: mail has to match a person to a company, and
-- the lead board is not the right place for that.
CREATE TABLE orgs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'prospect' CHECK (kind IN ('client','prospect','partner','vendor','internal')),
  email_domain TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX orgs_email_domain ON orgs(lower(email_domain)) WHERE email_domain IS NOT NULL;

CREATE TABLE people (
  id TEXT PRIMARY KEY,
  org_id TEXT REFERENCES orgs(id),
  name TEXT,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX people_email ON people(lower(email));

-- One row per card on the board.
CREATE TABLE leads (
  id           TEXT PRIMARY KEY,
  org_id       TEXT REFERENCES orgs(id),
  name         TEXT,
  business     TEXT,
  email        TEXT,
  website      TEXT,
  phone        TEXT,
  location     TEXT,
  source       TEXT NOT NULL DEFAULT 'manual'
                 CHECK (source IN ('scan','lab-inquiry','core-inquiry','contact','referral','manual')),
  stage        TEXT NOT NULL DEFAULT 'new' REFERENCES stage_rank(stage),
  next_step    TEXT,
  due_date     TEXT,                                   -- YYYY-MM-DD
  tags_json    TEXT NOT NULL DEFAULT '[]',
  brief_id     TEXT,                                   -- SCAN_KV key `brief:<id>`
  brief_status TEXT CHECK (brief_status IS NULL OR brief_status IN ('pending','sent')),
  intake_json  TEXT,                                   -- room, stuck, admire, operations, team, tools…
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  closed_at    TEXT,
  outcome      TEXT CHECK (outcome IS NULL OR outcome IN ('won','lost','dormant','delivered'))
);
CREATE INDEX leads_stage ON leads(stage);
CREATE INDEX leads_due ON leads(due_date);
CREATE UNIQUE INDEX leads_brief ON leads(brief_id) WHERE brief_id IS NOT NULL;

-- The timeline the drawer shows. Stage moves and sent briefs write one too,
-- so the history reads as one column rather than two.
CREATE TABLE notes (
  id      TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES leads(id),
  kind    TEXT NOT NULL DEFAULT 'note'
            CHECK (kind IN ('note','call','ai','stage','mail','brief','system')),
  text    TEXT NOT NULL,
  by      TEXT,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX notes_lead ON notes(lead_id, at);

-- Proposals (and later quotes and invoices) under Flight Deck's revision
-- rule: one editable draft, an approved version frozen, a change is a new
-- draft copied from it. The board saves into the draft and never sees this.
CREATE TABLE documents (
  id         TEXT PRIMARY KEY,
  lead_id    TEXT NOT NULL REFERENCES leads(id),
  kind       TEXT NOT NULL CHECK (kind IN ('proposal','quote','sow','change_order','invoice')),
  reference  TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX documents_lead ON documents(lead_id, kind);

CREATE TABLE document_versions (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  version     INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('draft','approved','superseded')),
  body_json   TEXT NOT NULL,
  total_cents INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  approved_at TEXT,
  approved_by TEXT
);
CREATE UNIQUE INDEX dv_doc_version ON document_versions(document_id, version);
CREATE UNIQUE INDEX dv_one_draft ON document_versions(document_id) WHERE status = 'draft';
CREATE TRIGGER dv_frozen BEFORE UPDATE ON document_versions
WHEN old.status IN ('approved','superseded')
 AND (new.body_json <> old.body_json OR new.total_cents <> old.total_cents OR new.version <> old.version)
BEGIN SELECT RAISE(ABORT, 'approved version is immutable: supersede it with a new draft'); END;

-- Append-only. Every derived number on the board is a query over this.
CREATE TABLE events (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,     -- stage.set brief.sent mail.sent mail.received doc.issued note.added demo.opened
  source       TEXT NOT NULL,     -- hq gmail access-logs scan
  source_key   TEXT NOT NULL,
  lead_id      TEXT REFERENCES leads(id),
  org_id       TEXT REFERENCES orgs(id),
  person_id    TEXT REFERENCES people(id),
  occurred_at  TEXT NOT NULL,
  payload_json TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX events_idempotency ON events(source, source_key);
CREATE INDEX events_lead ON events(lead_id, occurred_at);
CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;

-- Mail, for the hello@ sync. A thread belongs to a lead; its messages and
-- events hang off the thread, so re-homing a thread moves the whole history
-- without rewriting an append-only row.
CREATE TABLE threads (
  id              TEXT PRIMARY KEY,   -- Gmail threadId
  lead_id         TEXT REFERENCES leads(id),
  org_id          TEXT REFERENCES orgs(id),
  subject         TEXT,
  first_seen_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_message_at TEXT
);
CREATE INDEX threads_lead ON threads(lead_id);

CREATE TABLE messages (
  id         TEXT PRIMARY KEY,        -- Gmail message id
  thread_id  TEXT NOT NULL REFERENCES threads(id),
  rfc822_id  TEXT,
  direction  TEXT NOT NULL CHECK (direction IN ('out','in')),
  from_email TEXT NOT NULL,
  to_emails  TEXT,
  subject    TEXT,
  snippet    TEXT,
  person_id  TEXT REFERENCES people(id),
  sent_at    TEXT NOT NULL,
  synced_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX messages_thread ON messages(thread_id, sent_at);
CREATE UNIQUE INDEX messages_rfc822 ON messages(rfc822_id) WHERE rfc822_id IS NOT NULL;

CREATE TABLE sync_state (
  source     TEXT PRIMARY KEY,
  cursor     TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
