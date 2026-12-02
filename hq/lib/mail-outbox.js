// The outbox: draft, approve, deliver.
//
// Adapted from Flight Deck's mail-outbox.js. The shape is the same and one
// step is new: Flight Deck queues an acknowledgement the moment it decides to
// send one, because no person is involved. HQ writes a draft and waits. A
// person reads the words and approves them, and only then does the row become
// queueable. That is the same split the AI actions already follow, where
// Claude phrases and a person sends.
//
// The idempotency key is derived from what a message is *for*, never from
// when it was written, and it is a UNIQUE constraint rather than a decision
// made by the code doing the retrying. Two attempts to answer the same
// message produce the same key, the second insert hits the constraint, and
// the client is mailed once.

import { newId } from './events.js';
import { buildMessage, replySubject } from './mail-compose.js';
import { MailNotConnected } from './mail-transport.js';
import { senderFor } from './mail-sync.js';

const clean = (value, max = 300) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

export const MAX_ATTEMPTS = 4;

// ---- keys ------------------------------------------------------------------
// Deliberately readable. A key in a table someone is reading at 2am should say
// what it was for.
export const replyKey = ({ threadId, inReplyTo }) =>
  `reply:${clean(threadId, 120) || 'no-thread'}:${clean(inReplyTo, 200) || 'no-message-id'}`;
export const followUpKey = ({ leadId, on }) => `follow:${clean(leadId, 60)}:${clean(on, 10)}`;
export const introKey = ({ leadId, on }) => `intro:${clean(leadId, 60)}:${clean(on, 10)}`;

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---- writing one down ------------------------------------------------------

export async function draft(db, {
  lead_id = null, thread_id = null, mailbox_id = null, kind = 'reply',
  to, subject, text, in_reply_to = null, refs = null, key, by = null,
} = {}) {
  const address = clean(to, 320).toLowerCase();
  if (!ADDRESS.test(address)) throw new Error('That is not an email address.');
  const body = String(text ?? '').trim();
  if (!body) throw new Error('An empty message is not worth sending.');
  const idempotency = clean(key, 300)
    || (kind === 'reply' ? replyKey({ threadId: thread_id, inReplyTo: in_reply_to })
      : kind === 'intro' ? introKey({ leadId: lead_id, on: now().slice(0, 10) })
        : followUpKey({ leadId: lead_id, on: now().slice(0, 10) }));

  // A second draft for the same purpose is the same draft. Re-opening the
  // composer and writing again edits it; it does not queue a second message.
  const existing = await db.get('SELECT * FROM outbox WHERE idempotency_key = ?', [idempotency]);
  if (existing) {
    if (existing.status === 'sent') throw new Error('That message has already gone out.');
    if (existing.status === 'queued') throw new Error('That message is approved and waiting to send.');
    await db.run(
      `UPDATE outbox SET to_email = ?, subject = ?, body_text = ?, kind = ?, lead_id = ?,
         thread_id = ?, in_reply_to = ?, refs = ?, status = 'draft', drafted_by = ?, last_error = NULL
       WHERE id = ?`,
      [address, clean(subject, 200), body, kind, lead_id, thread_id, in_reply_to, refs, by, existing.id]);
    return db.get('SELECT * FROM outbox WHERE id = ?', [existing.id]);
  }

  const id = newId('msg');
  await db.run(
    `INSERT INTO outbox (id, lead_id, thread_id, mailbox_id, kind, to_email, subject, body_text,
       in_reply_to, refs, idempotency_key, status, drafted_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft',?)`,
    [id, lead_id, thread_id, mailbox_id, kind, address, clean(subject, 200), body,
      in_reply_to, refs, idempotency, by]);
  return db.get('SELECT * FROM outbox WHERE id = ?', [id]);
}

// Build the draft that answers a thread's newest inbound message, so the
// subject and the threading headers come from the record rather than from
// whoever is typing.
export async function replyDraft(db, { thread_id, text, by, lead_id = null }) {
  const thread = await db.get('SELECT * FROM threads WHERE id = ?', [thread_id]);
  if (!thread) throw new Error("That thread isn't here.");
  const last = await db.get(
    `SELECT * FROM messages WHERE thread_id = ? AND direction = 'in' ORDER BY sent_at DESC LIMIT 1`,
    [thread_id]);
  if (!last) throw new Error('Nothing inbound on that thread to answer.');
  const priorRefs = await db.all(
    `SELECT rfc822_id FROM messages WHERE thread_id = ? AND rfc822_id IS NOT NULL ORDER BY sent_at`,
    [thread_id]);
  return draft(db, {
    lead_id: lead_id ?? thread.lead_id, thread_id, kind: 'reply',
    to: last.from_email, subject: replySubject(thread.subject || last.subject),
    text, in_reply_to: last.rfc822_id,
    refs: priorRefs.map((r) => r.rfc822_id).join(' ') || null, by,
  });
}

// ---- the gate --------------------------------------------------------------

export async function approve(db, id, by) {
  const row = await db.get('SELECT * FROM outbox WHERE id = ?', [id]);
  if (!row) throw new Error("That message isn't here.");
  if (row.status === 'sent') throw new Error('That message has already gone out.');
  if (row.status !== 'draft') throw new Error(`That message is ${row.status}, not a draft.`);
  await db.run(
    `UPDATE outbox SET status = 'queued', approved_by = ?, approved_at = ? WHERE id = ?`,
    [by || null, now(), id]);
  return db.get('SELECT * FROM outbox WHERE id = ?', [id]);
}

export async function cancel(db, id) {
  const row = await db.get('SELECT * FROM outbox WHERE id = ?', [id]);
  if (!row) throw new Error("That message isn't here.");
  if (row.status === 'sent') throw new Error('That message has already gone out.');
  await db.run(`UPDATE outbox SET status = 'cancelled' WHERE id = ?`, [id]);
  return db.get('SELECT * FROM outbox WHERE id = ?', [id]);
}

// ---- reading it ------------------------------------------------------------

export async function outbox(db, { limit = 40 } = {}) {
  const rows = await db.all(
    `SELECT o.*, l.business, l.name AS contact
       FROM outbox o LEFT JOIN leads l ON l.id = o.lead_id
      ORDER BY CASE o.status WHEN 'draft' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
               o.created_at DESC
      LIMIT ?`, [limit]);
  return rows;
}

export const claimQueued = (db, limit = 10) =>
  db.all(`SELECT * FROM outbox WHERE status = 'queued' AND attempts < ? ORDER BY created_at LIMIT ?`,
    [MAX_ATTEMPTS, limit]);

// ---- sending ---------------------------------------------------------------

// `send` is injected, so the whole path is checkable against asserted request
// shapes with no network. It is handed a finished RFC 5322 message and the
// Gmail thread to keep it in.
export async function deliverQueued(db, { send, from, fromName = '', nameFor, limit = 10, random } = {}) {
  const rows = await claimQueued(db, limit);
  const out = { attempted: 0, sent: 0, failed: 0, waiting: 0 };
  for (const row of rows) {
    out.attempted += 1;
    let message;
    try {
      // The person who said yes is the person whose name is on it. Falling
      // back to whoever wrote it, then to the deployment-wide name.
      const signedBy = nameFor ? nameFor(row.approved_by || row.drafted_by) : fromName;
      message = buildMessage({
        from, fromName: signedBy, to: row.to_email, subject: row.subject, text: row.body_text,
        inReplyTo: row.in_reply_to || '', references: (row.refs || '').split(/\s+/).filter(Boolean), random,
      });
    } catch (e) {
      // A message that cannot be built will never build. Fail it now rather
      // than retrying the same bad row three more times.
      await db.run(`UPDATE outbox SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?`,
        [clean(e.message, 300), row.id]);
      out.failed += 1;
      continue;
    }
    try {
      const result = await send({ raw: message.gmailRaw, threadId: row.provider_thread || null });
      await db.run(
        `UPDATE outbox SET status = 'sent', provider_id = ?, provider_thread = ?, sent_at = ?,
           attempts = attempts + 1, last_error = NULL WHERE id = ?`,
        [result?.id ?? null, result?.threadId ?? null, now(), row.id]);
      out.sent += 1;
    } catch (e) {
      const attempts = (row.attempts ?? 0) + 1;
      // Not connected is not the message's fault: leave it queued without
      // burning an attempt, so reconnecting the mailbox sends it.
      const stall = e instanceof MailNotConnected;
      await db.run(
        `UPDATE outbox SET attempts = ?, last_error = ?, status = ? WHERE id = ?`,
        [stall ? (row.attempts ?? 0) : attempts, clean(e.message, 300),
          !stall && attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', row.id]);
      if (!stall && attempts >= MAX_ATTEMPTS) out.failed += 1; else out.waiting += 1;
    }
  }
  return out;
}

// What the routes and the board load both call. No connected mailbox is not
// an error: approved messages wait where they are until one exists.
export async function deliverOutbox(db, env, { fetcher = fetch, limit = 10 } = {}) {
  const waiting = await claimQueued(db, limit);
  if (!waiting.length) return { attempted: 0, sent: 0, failed: 0, waiting: 0 };
  const sender = await senderFor(db, env, fetcher);
  if (!sender) return { attempted: 0, sent: 0, failed: 0, waiting: waiting.length, reason: 'no mailbox connected' };
  return deliverQueued(db, { send: sender.send, from: sender.from, fromName: sender.fromName,
                             nameFor: sender.nameFor, limit });
}
