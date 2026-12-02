// The outbox: composing, the approval gate, and sending against a fake Google.
// No network, no credentials.
//   node hq/test/outbox.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { generateKey, encryptSecret } from '../lib/secrets.js';
import { buildMessage, replySubject, formatAddress, newMessageId } from '../lib/mail-compose.js';
import { draft, replyDraft, approve, cancel, outbox, deliverQueued, deliverOutbox,
         replyKey, followUpKey, MAX_ATTEMPTS } from '../lib/mail-outbox.js';
import { gmailSender, MailNotConnected } from '../lib/mail-transport.js';
import { senderName } from '../lib/mail-sync.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);
const threw = async (fn, match, label) => {
  try { await fn(); ok(false, `${label} (nothing was thrown)`); }
  catch (e) { ok(match.test(e.message), `${label}  (${e.message})`); }
};

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
function fresh() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  const db = nodeAdapter(sqlite);
  return { sqlite, db };
}

const HELLO = 'hello@kernel-collective.com';
const USER = 'ryan@kernel-collective.example';
const KEY = generateKey();
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER, MAIL_SECRET_KEY: KEY };
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

async function seedLead(db, { id = 'lead_1', business = 'Mill Bluff Coffee', email = 'jonah@millbluff.example' } = {}) {
  await db.run(`INSERT INTO leads (id, name, business, email, stage, source) VALUES (?,?,?,?,'sent','scan')`,
    [id, 'Jonah Reyes', business, email]);
  return id;
}
async function seedThread(db, { leadId = 'lead_1', threadId = 'th_1' } = {}) {
  await db.run(`INSERT INTO threads (id, lead_id, subject, last_message_at) VALUES (?,?,?,?)`,
    [threadId, leadId, 'Question about the Lab', iso(new Date())]);
  await db.run(
    `INSERT INTO messages (id, thread_id, rfc822_id, direction, from_email, to_emails, subject, sent_at)
     VALUES ('m1', ?, '<first@mail.example>', 'in', 'jonah@millbluff.example', ?, 'Question about the Lab', ?)`,
    [threadId, HELLO, iso(new Date(Date.now() - 864e5))]);
  await db.run(
    `INSERT INTO messages (id, thread_id, rfc822_id, direction, from_email, to_emails, subject, sent_at)
     VALUES ('m2', ?, '<second@mail.example>', 'in', 'jonah@millbluff.example', ?, 'Re: Question about the Lab', ?)`,
    [threadId, HELLO, iso(new Date())]);
  return threadId;
}
async function connectMailbox(db) {
  await db.run(
    `INSERT INTO mailboxes (id, address, client_id, client_secret, refresh_token, label_name, label_id, cursor, status)
     VALUES ('mb1', ?, 'cid.apps.googleusercontent.com', ?, ?, 'Kernel/HQ', 'Label_7', '900', 'connected')`,
    [HELLO, await encryptSecret(ENV, 'client-secret'), await encryptSecret(ENV, 'refresh-token')]);
}

// A Google that answers the token refresh and messages.send, and records what it was handed.
function fakeGoogle({ sendStatus = 200, sendError = '', id = 'gmail_1', threadId = 'gthread_1' } = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const href = String(url);
    // The token endpoint is posted form-encoded and messages.send as JSON, so
    // the fake has to cope with both rather than assuming one.
    let body = null;
    if (init.body) { try { body = JSON.parse(init.body); } catch { body = String(init.body); } }
    calls.push({ url: href, body });
    if (href.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'access-1', expires_in: 3600 }), { status: 200 });
    }
    if (href.includes('/messages/send')) {
      if (sendStatus !== 200) {
        return new Response(JSON.stringify({ error: { message: sendError || 'nope' } }), { status: sendStatus });
      }
      return new Response(JSON.stringify({ id, threadId }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetcher, calls };
}

const post = (db, body, fetchImpl) => respond({
  method: 'POST', search: '', body, db, env: ENV,
  request: new Request('https://kernel-collective.com/api/hq'), fetchImpl,
});

// ---------------------------------------------------------------- composing
section('The composer');
{
  const m = buildMessage({
    from: HELLO, fromName: 'Kernel Collective', to: 'jonah@millbluff.example',
    subject: 'Re: Question about the Lab', text: 'Happy to talk Thursday.',
    inReplyTo: '<second@mail.example>', references: ['<first@mail.example>', '<second@mail.example>'],
    date: new Date('2026-12-02T10:00:00Z'), messageId: 'fixed.id@kernel-collective.com',
  });
  ok(m.raw.includes('From: Kernel Collective <hello@kernel-collective.com>'), 'From carries the display name');
  ok(m.raw.includes('To: jonah@millbluff.example'), 'To is the recipient');
  ok(m.raw.includes('In-Reply-To: <second@mail.example>'), 'In-Reply-To points at the message answered');
  ok(/References: <first@mail\.example> <second@mail\.example>/.test(m.raw), 'References carries the chain in order');
  ok(!/References:.*<second@mail\.example>.*<second@mail\.example>/.test(m.raw), 'the chain is deduplicated');
  ok(m.raw.includes('Content-Transfer-Encoding: base64'), 'the body is base64 with a declared charset');
  ok(!/[+/=]/.test(m.gmailRaw), 'gmailRaw is base64url with no padding');
  ok(!/Auto-Submitted/.test(m.raw), 'a person-approved message is not labelled auto-generated');
  eq(m.messageId, 'fixed.id@kernel-collective.com', 'the Message-ID is returned unbracketed');

  const accented = buildMessage({ from: HELLO, to: 'a@b.com', subject: 'Café hours', text: 'x' });
  ok(accented.raw.includes('Subject: =?UTF-8?B?'), 'a non-ASCII subject is RFC 2047 encoded');

  eq(replySubject('Re: Re:  Re: hello'), 'Re: hello', 'only one Re: survives');
  eq(replySubject('hello'), 'Re: hello', 'Re: is added when missing');
  eq(formatAddress('a@b.com', 'Corcoran, Ryan'), '"Corcoran, Ryan" <a@b.com>', 'a comma in a name is quoted');
  ok(newMessageId(HELLO).endsWith('@kernel-collective.com'), 'a new id is on the sending domain');
  await threw(async () => buildMessage({ from: HELLO, to: 'a@b.com', subject: 's', text: '  ' }),
    /empty message/, 'an empty body is refused');
  await threw(async () => buildMessage({ from: HELLO, to: '', subject: 's', text: 'x' }),
    /recipient/, 'a message with no recipient is refused');
}

section('Keys are derived from purpose, not from time');
{
  eq(replyKey({ threadId: 't1', inReplyTo: '<a@b>' }), replyKey({ threadId: 't1', inReplyTo: '<a@b>' }),
    'the same reply produces the same key');
  ok(replyKey({ threadId: 't1', inReplyTo: '<a@b>' }) !== replyKey({ threadId: 't1', inReplyTo: '<c@d>' }),
    'answering a different message produces a different key');
  ok(followUpKey({ leadId: 'lead_1', on: '2026-12-02' }).startsWith('follow:lead_1:'), 'a follow-up key names its lead');
}

// ------------------------------------------------------------ the gate
section('Drafting and the approval gate');
{
  const { db } = fresh();
  await seedLead(db);
  const row = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'Hello',
    text: 'First draft.', kind: 'intro', by: USER });
  eq(row.status, 'draft', 'a new message starts as a draft');
  eq(row.drafted_by, USER, 'the draft records who wrote it');

  const again = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'Hello',
    text: 'Second thoughts.', kind: 'intro', by: USER });
  eq(again.id, row.id, 'drafting the same thing twice edits the draft rather than adding one');
  eq(again.body_text, 'Second thoughts.', 'the edit took');
  eq((await db.all('SELECT id FROM outbox')).length, 1, 'there is still one row');

  await threw(() => draft(db, { lead_id: 'lead_1', to: 'not-an-address', text: 'x' }),
    /not an email address/, 'a bad address is refused');

  const approved = await approve(db, row.id, USER);
  eq(approved.status, 'queued', 'approving queues it');
  eq(approved.approved_by, USER, 'approval records who said yes');
  await threw(() => approve(db, row.id, USER), /not a draft/, 'approving twice is refused');

  const second = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'Other',
    text: 'Another.', kind: 'follow_up', by: USER });
  const cancelled = await cancel(db, second.id);
  eq(cancelled.status, 'cancelled', 'a draft can be cancelled');
}

section('A reply is built from the thread, not from whoever is typing');
{
  const { db } = fresh();
  await seedLead(db); await seedThread(db);
  const row = await replyDraft(db, { thread_id: 'th_1', text: 'Thursday works.', by: USER });
  eq(row.to_email, 'jonah@millbluff.example', 'it answers whoever wrote last');
  eq(row.subject, 'Re: Question about the Lab', 'the subject carries forward with one Re:');
  eq(row.in_reply_to, '<second@mail.example>', 'it answers the newest inbound message');
  ok(row.refs.includes('<first@mail.example>') && row.refs.includes('<second@mail.example>'),
    'the References chain is the whole thread');
  eq(row.lead_id, 'lead_1', 'the draft belongs to the thread\'s lead');
  await threw(() => replyDraft(db, { thread_id: 'nope', text: 'x' }), /isn't here/, 'an unknown thread is refused');
}

// ---------------------------------------------------------------- sending
section('Delivery');
{
  const { db } = fresh();
  await seedLead(db); await seedThread(db); await connectMailbox(db);
  const d = await replyDraft(db, { thread_id: 'th_1', text: 'Thursday works.', by: USER });

  const google = fakeGoogle();
  const idle = await deliverOutbox(db, ENV, { fetcher: google.fetcher });
  eq(idle.attempted, 0, 'a draft is not delivered: only approved messages are');

  await approve(db, d.id, USER);
  const out = await deliverOutbox(db, ENV, { fetcher: google.fetcher });
  eq([out.attempted, out.sent, out.failed], [1, 1, 0], 'the approved message goes');

  const sent = await db.get('SELECT * FROM outbox WHERE id = ?', [d.id]);
  eq(sent.status, 'sent', 'the row is marked sent');
  eq(sent.provider_id, 'gmail_1', "Gmail's message id is kept");
  ok(sent.sent_at, 'the time it went is recorded');

  const sendCall = google.calls.find((c) => c.url.includes('/messages/send'));
  ok(sendCall && typeof sendCall.body.raw === 'string', 'Gmail was handed a raw message');
  const decoded = Buffer.from(sendCall.body.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  ok(decoded.includes('In-Reply-To: <second@mail.example>'), 'the message on the wire is threaded');
  ok(decoded.includes(`From: Kernel Collective <${HELLO}>`), 'it is sent as the connected mailbox');

  const second = await deliverOutbox(db, ENV, { fetcher: google.fetcher });
  eq(second.attempted, 0, 'a second delivery pass sends nothing twice');

  await threw(() => draft(db, { lead_id: 'lead_1', thread_id: 'th_1', to: 'jonah@millbluff.example',
    text: 'again', in_reply_to: '<second@mail.example>' }),
    /already gone out/, 'drafting the same reply again is refused once it has been sent');
}

section('A sent message is a record');
{
  const { sqlite, db } = fresh();
  await seedLead(db); await connectMailbox(db);
  const d = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'S', text: 'Body.', by: USER });
  await approve(db, d.id, USER);
  await deliverOutbox(db, ENV, { fetcher: fakeGoogle().fetcher });
  let blocked = false;
  try { sqlite.exec(`UPDATE outbox SET body_text = 'rewritten' WHERE id = '${d.id}'`); }
  catch (e) { blocked = /record, not a draft/.test(e.message); }
  ok(blocked, 'the body of a sent message cannot be rewritten');
  blocked = false;
  try { sqlite.exec(`DELETE FROM outbox WHERE id = '${d.id}'`); }
  catch (e) { blocked = /record, not a draft/.test(e.message); }
  ok(blocked, 'a sent message cannot be deleted');
}

section('When sending goes wrong');
{
  const { db } = fresh();
  await seedLead(db); await connectMailbox(db);
  const d = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'S', text: 'Body.', by: USER });
  await approve(db, d.id, USER);

  const broken = fakeGoogle({ sendStatus: 500, sendError: 'backend error' });
  const first = await deliverOutbox(db, ENV, { fetcher: broken.fetcher });
  eq([first.sent, first.waiting], [0, 1], 'a failure leaves it waiting rather than lost');
  let row = await db.get('SELECT * FROM outbox WHERE id = ?', [d.id]);
  eq(row.attempts, 1, 'the attempt is counted');
  ok(/backend error/.test(row.last_error), "Google's own reason is kept");
  eq(row.status, 'queued', 'it is still queued for another try');

  for (let i = 0; i < MAX_ATTEMPTS; i++) await deliverOutbox(db, ENV, { fetcher: broken.fetcher });
  row = await db.get('SELECT * FROM outbox WHERE id = ?', [d.id]);
  eq(row.status, 'failed', `after ${MAX_ATTEMPTS} attempts it stops and says so`);
  const after = await deliverOutbox(db, ENV, { fetcher: broken.fetcher });
  eq(after.attempted, 0, 'a failed message is not retried forever');
}

section('A disconnected mailbox is not the message\'s fault');
{
  const { db } = fresh();
  await seedLead(db);
  const d = await draft(db, { lead_id: 'lead_1', to: 'jonah@millbluff.example', subject: 'S', text: 'Body.', by: USER });
  await approve(db, d.id, USER);
  const out = await deliverOutbox(db, ENV, { fetcher: fakeGoogle().fetcher });
  eq([out.attempted, out.waiting], [0, 1], 'with no mailbox connected nothing is attempted');
  eq(out.reason, 'no mailbox connected', 'and it says why');
  const row = await db.get('SELECT * FROM outbox WHERE id = ?', [d.id]);
  eq([row.status, row.attempts], ['queued', 0], 'the message waits without burning an attempt');

  // Gmail refusing the credentials mid-flight is the same situation.
  await connectMailbox(db);
  const refused = await deliverQueued(db, {
    send: async () => { throw new MailNotConnected('Google refused the stored credentials.'); },
    from: HELLO,
  });
  eq(refused.waiting, 1, 'a credential refusal leaves it queued');
  const still = await db.get('SELECT * FROM outbox WHERE id = ?', [d.id]);
  eq(still.attempts, 0, 'and still does not burn an attempt');
}

section('Through the router');
{
  const { db } = fresh();
  await seedLead(db); await seedThread(db); await connectMailbox(db);
  const google = fakeGoogle();

  const drafted = await post(db, { action: 'reply-draft', thread_id: 'th_1', text: 'Thursday works.' }, google.fetcher);
  eq(drafted.status, 200, 'reply-draft answers 200');
  eq(drafted.body.message.status, 'draft', 'it comes back as a draft');

  const listed = await post(db, { action: 'outbox' }, google.fetcher);
  eq(listed.body.outbox.length, 1, 'the outbox lists it');
  eq(listed.body.outbox[0].business, 'Mill Bluff Coffee', 'with the business it belongs to');

  const approvedRes = await post(db,
    { action: 'approve-message', message_id: drafted.body.message.id }, google.fetcher);
  eq(approvedRes.body.sent.sent, 1, 'approving sends it there and then');
  eq(approvedRes.body.message.status, 'sent', 'and the row comes back sent');

  const cancelled = await post(db, { action: 'cancel-message', message_id: drafted.body.message.id }, google.fetcher);
  eq(cancelled.status, 400, 'cancelling something already sent is refused');

  const unknown = await post(db, { action: 'approve-message' }, google.fetcher);
  eq(unknown.status, 400, 'approving nothing in particular is refused');
}

section('Whose name is on it');
{
  const env = { HQ_SEND_NAME: 'Ryan Corcoran',
                HQ_SEND_NAMES: 'ryan@kernel-collective.com=Ryan Corcoran,kate@kernel-collective.com=Kate Corcoran' };
  eq(senderName(env, 'kate@kernel-collective.com'), 'Kate Corcoran',
     "a second approver signs with her own name, not the deployment's");
  eq(senderName(env, 'RYAN@Kernel-Collective.COM'), 'Ryan Corcoran', 'the address is matched case-blind');
  eq(senderName(env, 'someone@else.example'), 'Ryan Corcoran', 'anyone unmapped falls back to HQ_SEND_NAME');
  eq(senderName(env, ''), 'Ryan Corcoran', 'and so does no address at all');
  eq(senderName({}, 'kate@kernel-collective.com'), 'Kernel Collective',
     'with nothing configured it is the business');
  eq(senderName({ HQ_SEND_NAMES: 'broken,=nameless,ryan@x=  ' }, 'ryan@x'), 'Kernel Collective',
     'a malformed map is ignored rather than producing an empty name');

  // End to end: the header carries the approver, not the var.
  const { db } = fresh();
  await db.run("INSERT INTO leads (id, name, email, source, stage) VALUES ('ld_k','Nora Pike','nora@example.com','referral','new')");
  const row = await draft(db, { lead_id: 'ld_k', to: 'nora@example.com', kind: 'follow_up',
                                subject: 'Picking this back up', text: 'Morning Nora —', by: 'kate@kernel-collective.com' });
  await approve(db, row.id, 'kate@kernel-collective.com');
  let seen = null;
  await deliverQueued(db, {
    from: 'hello@kernel-collective.com',
    nameFor: (email) => senderName(env, email),
    send: async ({ raw }) => { seen = Buffer.from(raw, 'base64url').toString('utf8'); return { id: 'g1', threadId: 't1' }; },
  });
  ok(seen && seen.startsWith('From: Kate Corcoran <hello@kernel-collective.com>'),
     'the message Kate approved goes out over Kate\'s name');
}

console.log(`\n${pass} checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
