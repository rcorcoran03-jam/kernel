-- Tokenised links for the public brief page (deploy/brief.html).
--
-- The page asks for /api/brief?id=…&t=…, so the token is the only thing
-- standing between a stranger and someone else's brief. Only its hash is
-- stored: a leaked database row cannot be replayed as a link.

CREATE TABLE brief_links (
  id         TEXT PRIMARY KEY,
  lead_id    TEXT NOT NULL REFERENCES leads(id),
  brief_id   TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE UNIQUE INDEX brief_links_hash ON brief_links(token_hash);
CREATE INDEX brief_links_brief ON brief_links(brief_id);
