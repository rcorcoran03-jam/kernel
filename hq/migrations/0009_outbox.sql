-- The outbox: what HQ sends, written down before it is attempted.
--
-- Queueing and sending are two steps on purpose. A message exists as a row
-- before anything leaves the building, so a send that fails halfway is a row
-- with an error on it rather than a thing that may or may not have reached a
-- client. Retrying is then safe, because what makes it safe is a database
-- constraint rather than a decision made by the code doing the retrying.
--
-- Three things this adds that the read-only sync did not need:
--
--   * An approval gate. A draft is not queued. Claude phrases, the record
--     decides, and a person approves, which is the same split the AI actions
--     already follow. Delivery only ever looks at 'queued'.
--   * An idempotency key derived from what a message is *for*, never from when
--     it was written. Two attempts to reply to the same message produce the
--     same key, the second insert hits the constraint, and the client is
--     mailed once.
--   * A body we keep. Inbound mail is still metadata only, because Gmail holds
--     the client's mail and HQ holds the id. What HQ composed itself is ours,
--     and keeping it is what lets the board show the words before sending is
--     switched on at all.
--
-- Backfill: none, this is a new table.

CREATE TABLE outbox (
  id              TEXT PRIMARY KEY,
  lead_id         TEXT REFERENCES leads(id),
  thread_id       TEXT REFERENCES threads(id),
  mailbox_id      TEXT REFERENCES mailboxes(id),
  kind            TEXT NOT NULL DEFAULT 'reply'
                    CHECK (kind IN ('reply','follow_up','intro','other')),
  to_email        TEXT NOT NULL,
  subject         TEXT NOT NULL DEFAULT '',
  body_text       TEXT NOT NULL DEFAULT '',
  in_reply_to     TEXT,                    -- the RFC822 id this answers
  refs            TEXT,                    -- the References header to carry on
  idempotency_key TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','queued','sent','failed','cancelled')),
  provider_id     TEXT,                    -- Gmail's message id once sent
  provider_thread TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  drafted_by      TEXT,
  approved_by     TEXT,
  approved_at     TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  sent_at         TEXT
);

CREATE UNIQUE INDEX outbox_idempotency ON outbox(idempotency_key);
CREATE INDEX outbox_pending ON outbox(status, created_at);
CREATE INDEX outbox_lead ON outbox(lead_id, created_at);

-- Once it has gone, it is a record of what was sent rather than a draft. The
-- same reasoning as an approved document version: the thing a client received
-- cannot be edited afterwards to say something else.
CREATE TRIGGER outbox_sent_frozen BEFORE UPDATE ON outbox
WHEN old.status = 'sent'
 AND (new.body_text <> old.body_text OR new.subject <> old.subject
      OR new.to_email <> old.to_email OR new.status <> old.status)
BEGIN SELECT RAISE(ABORT, 'a sent message is a record, not a draft'); END;

CREATE TRIGGER outbox_no_delete BEFORE DELETE ON outbox
WHEN old.status = 'sent'
BEGIN SELECT RAISE(ABORT, 'a sent message is a record, not a draft'); END;
