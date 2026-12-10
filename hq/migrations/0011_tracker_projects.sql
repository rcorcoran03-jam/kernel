-- Projects pushed in from the Kernel projects tracker in Claude.
--
-- The tracker is where projects are planned and their steps moved; HQ only
-- mirrors it, so the leads board and the project list sit on one screen.
-- Every push is the whole list, so this table is replaced rather than edited:
-- a project deleted in the tracker disappears here on the next push, and a
-- replayed push writes the same rows again.
--
-- Separate from leads on purpose. A lead is someone in the pipeline; a project
-- is a piece of work, and most of them (the site, HQ itself, a class) are not
-- anyone's lead. Where they overlap, the names say so.

CREATE TABLE tracker_projects (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  client        TEXT,
  arm           TEXT,
  stage         TEXT,
  built         TEXT,
  heat          INTEGER NOT NULL DEFAULT 0 CHECK (heat BETWEEN 0 AND 5),
  status        TEXT,
  next_step     TEXT,
  steps_open    INTEGER NOT NULL DEFAULT 0,
  steps_doing   INTEGER NOT NULL DEFAULT 0,
  steps_blocked INTEGER NOT NULL DEFAULT 0,
  steps_done    INTEGER NOT NULL DEFAULT 0,
  url           TEXT,
  position      INTEGER NOT NULL DEFAULT 0,
  synced_at     TEXT NOT NULL
);
