-- Time from mail and meetings, plus time added by hand.
--
-- HQ suggests an entry for mail sent to, and meetings held with, the people on
-- a project. A suggestion with a project is kept on its own after a day unless
-- Ryan or Kate changes or dismisses it; one with no project waits for someone
-- to file it. Entries added by hand are kept straight away. The tracker's
-- scheduled run collects kept entries into the tracker, which stays the
-- record of hours.
--
-- project_contacts is what makes this narrow on purpose: HQ only asks Gmail
-- for sent mail to these addresses and domains, and drops any meeting with
-- nobody on the list. Mail to anyone else never reaches HQ. HQ fills the list
-- in from each project's client site and the matching lead's email; anything
-- it filled in that a person removes stays removed (muted).

CREATE TABLE project_contacts (
  pattern     TEXT PRIMARY KEY,           -- lowercased address, or @domain
  project_id  TEXT NOT NULL,              -- a tracker project id
  added_by    TEXT,                       -- a person's email, or 'auto' when HQ filled it in
  muted       INTEGER NOT NULL DEFAULT 0, -- removed by a person; HQ won't fill it in again
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE time_entries (
  id           TEXT PRIMARY KEY,
  source       TEXT NOT NULL CHECK (source IN ('mail','meeting','manual')),
  source_ref   TEXT NOT NULL UNIQUE,      -- mail:<thread>:<day>, meeting:<event>:<start> or manual:<id>
  project_id   TEXT,                      -- null until someone files it
  title        TEXT NOT NULL,
  who          TEXT,                      -- the project-side people involved
  day          TEXT NOT NULL,             -- YYYY-MM-DD in HQ's time zone
  at           TEXT NOT NULL,             -- ISO time of the last message, or the meeting start
  minutes      INTEGER NOT NULL CHECK (minutes >= 0),
  estimate     INTEGER NOT NULL DEFAULT 1, -- mail is a guess; a meeting's length is not
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','kept','dismissed')),
  reviewed_by  TEXT,
  reviewed_at  TEXT,
  collected_at TEXT,                      -- when the tracker took it
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX time_entries_status ON time_entries(status, day);
