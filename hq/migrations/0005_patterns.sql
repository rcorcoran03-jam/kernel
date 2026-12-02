-- The pattern registry.
--
-- What makes a studio a studio rather than a run of one-offs: the same small
-- set of rules, each one already proven in a named build. Internally it turns
-- scoping into citation. Externally it is the argument.

CREATE TABLE patterns (
  id         TEXT PRIMARY KEY,
  slug       TEXT NOT NULL,
  name       TEXT NOT NULL,
  problem    TEXT NOT NULL,          -- what goes wrong without it
  rule       TEXT NOT NULL,          -- the rule itself, in one or two sentences
  reach_for  TEXT,                   -- when to use it in a scope
  status     TEXT NOT NULL DEFAULT 'proven' CHECK (status IN ('proven','emerging','retired')),
  public     INTEGER NOT NULL DEFAULT 1,   -- 0 = internal only, kept off any public page
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX patterns_slug ON patterns(slug);

-- Where each one is actually implemented. A pattern with no uses is a notion,
-- not a pattern, which is why this is a table rather than a text field.
CREATE TABLE pattern_uses (
  id         TEXT PRIMARY KEY,
  pattern_id TEXT NOT NULL REFERENCES patterns(id),
  build      TEXT NOT NULL,          -- flight-deck, roast-desk, kernel-hq, farm-of-dreams…
  detail     TEXT,                   -- where in that build, in one line
  reference  TEXT,                   -- a path or file worth opening
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX pattern_uses_pattern ON pattern_uses(pattern_id);
CREATE UNIQUE INDEX pattern_uses_once ON pattern_uses(pattern_id, build, COALESCE(detail, ''));

CREATE VIEW v_patterns AS
SELECT p.*, (SELECT count(*) FROM pattern_uses u WHERE u.pattern_id = p.id) AS uses
FROM patterns p;
