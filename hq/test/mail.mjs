// The hello@ sync, against a fake Google. No network, no credentials.
//   node hq/test/mail.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { generateKey, encryptSecret, decryptSecret } from '../lib/secrets.js';
import { startConnect, finishConnect, syncMailbox, syncIfStale, ingest, mailStatus, mailbox,
         unassignedThreads, assignThread, dismissThread, restoreThread,
         dismissedThreads } from '../lib/mail-sync.js';
import { isAutomated } from '../lib/mail-guards.js';
import { scanMail, readBody, triageGroup } from '../lib/mail-scan.js';
import { normalize } from '../lib/mail-transport.js';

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
  return { sqlite, db: nodeAdapter(sqlite) };
}

const KEY = generateKey();
const HELLO = 'hello@kernel-collective.com';
const USER = 'ryan@kernel-collective.example';
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER, MAIL_SECRET_KEY: KEY, HQ_SYNC_LABEL: 'Kernel/HQ' };
const days = (n) => new Date(Date.now() - n * 864e5).toISOString().replace(/\.\d{3}Z$/, 'Z');
const jsonRes = (data, status = 200) => new Response(JSON.stringify(data), { status });

const message = ({ id, threadId, from, to = [HELLO], subject = 'Hello', date, headers = {}, snippet = '' }) => ({
  id, threadId, snippet, internalDate: String(Date.parse(date)),
  labelIds: ['Label_7'],
  payload: { headers: [
    { name: 'From', value: from }, { name: 'To', value: to.join(', ') },
    { name: 'Subject', value: subject }, { name: 'Date', value: date },
    { name: 'Message-ID', value: `<${id}@mail.example>` },
    ...Object.entries(headers).map(([name, value]) => ({ name, value })),
  ] },
});

function fakeGoogle({ pages = [], store = {}, historyId = '9100', email = HELLO,
                      labels = [{ id: 'Label_7', name: 'Kernel/HQ' }], tokenError = null, historyStatus = 200 } = {}) {
  const calls = [];
  const queue = [...pages];
  const fetcher = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      if (tokenError) return jsonRes({ error: 'invalid_grant', error_description: tokenError }, 400);
      const form = new URLSearchParams(init.body);
      return form.get('grant_type') === 'authorization_code'
        ? jsonRes({ refresh_token: 'refresh-abc', access_token: 'access-1', expires_in: 3599, scope: 'gmail.readonly' })
        : jsonRes({ access_token: 'access-2', expires_in: 3599 });
    }
    if (String(url).includes('/labels')) return jsonRes({ labels });
    if (String(url).includes('/profile')) return jsonRes({ emailAddress: email, historyId });
    if (String(url).includes('/history?')) {
      if (historyStatus !== 200) return jsonRes({ error: 'gone' }, historyStatus);
      return jsonRes(queue.shift() ?? { historyId });
    }
    const hit = String(url).match(/\/messages\/([^?]+)/);
    if (hit && store[decodeURIComponent(hit[1])]) return jsonRes(store[decodeURIComponent(hit[1])]);
    return jsonRes({ error: 'not found' }, 404);
  };
  return { fetcher, calls };
}

const connect = async (db, google, env = ENV) => {
  const { state } = await startConnect(db, env, {
    address: HELLO, clientId: 'client-1.apps.googleusercontent.com', clientSecret: 'shh-client-secret',
    redirectUri: 'https://kernel-collective.com/api/hq/oauth',
  });
  return finishConnect(db, env, { code: 'auth-code', state, redirectUri: 'https://kernel-collective.com/api/hq/oauth' }, google.fetcher);
};

// ------------------------------------------------------------------ secrets
section('Credentials · nothing is stored in the clear');
{
  const { db } = fresh();
  await threw(() => startConnect(db, { ...ENV, MAIL_SECRET_KEY: '' }, {
    address: HELLO, clientId: 'c', clientSecret: 'shh', redirectUri: 'https://x/api/hq/oauth' }),
    /MAIL_SECRET_KEY/, 'with no key, connecting is refused');
  eq((await db.get('SELECT count(*) c FROM mailboxes')).c, 0, 'and no mailbox row is written at all');

  const sealed = await encryptSecret(ENV, 'shh-client-secret');
  ok(!sealed.includes('shh-client-secret'), 'an encrypted value does not contain its plaintext');
  eq(await decryptSecret(ENV, sealed), 'shh-client-secret', 'and it round-trips');
  await threw(() => decryptSecret({ MAIL_SECRET_KEY: generateKey() }, sealed),
    /could not be read/, 'another key cannot read it');
  await threw(() => decryptSecret(ENV, sealed.slice(0, -4) + 'AAAA'),
    /could not be read/, 'a tampered envelope fails rather than decrypting to something else');
}

section('Connecting the mailbox');
{
  const { db } = fresh();
  const google = fakeGoogle();
  const { url } = await startConnect(db, ENV, {
    address: HELLO, clientId: 'client-1', clientSecret: 'shh-client-secret',
    redirectUri: 'https://kernel-collective.com/api/hq/oauth' });
  const q = new URL(url).searchParams;
  eq([q.get('access_type'), q.get('prompt')], ['offline', 'consent'],
     'consent is asked for afresh, or Google may return no refresh token');
  eq(q.get('redirect_uri'), 'https://kernel-collective.com/api/hq/oauth', 'the redirect is exact');
  eq(q.get('login_hint'), HELLO, 'the mailbox is suggested');
  ok(q.get('scope').includes('gmail.readonly'), 'read-only is requested');
  ok(q.get('scope').includes('gmail.send'), 'and send, for replying on thread from the outbox');
  ok(!q.get('scope').includes('gmail.modify'), 'but not modify: labelling is not worth a restricted scope');
  ok(!q.get('scope').includes('mail.google.com'), 'and not full access, the largest review surface there is');

  const row = await db.get('SELECT * FROM mailboxes');
  ok(!JSON.stringify(row).includes('shh-client-secret'), 'the client secret is stored encrypted');
  eq(row.status, 'new', 'the mailbox is not connected until the round trip finishes');

  const status = await finishConnect(db, ENV,
    { code: 'auth-code', state: q.get('state'), redirectUri: 'https://kernel-collective.com/api/hq/oauth' }, google.fetcher);
  eq([status.connected, status.status, status.address], [true, 'connected', HELLO], 'the round trip connects it');
  const done = await db.get('SELECT * FROM mailboxes');
  ok(!JSON.stringify(done).includes('refresh-abc'), 'the refresh token is stored encrypted too');
  eq(await decryptSecret(ENV, done.refresh_token), 'refresh-abc', 'and can be read back with the key');
  eq([done.label_id, done.cursor], ['Label_7', '9100'], 'the label is resolved and the cursor starts at now');
  ok(!done.connect_state, 'the one-use state is cleared');
  ok(!(await mailStatus(db, ENV)).refresh_token, 'status never returns the credential itself');
}

section('A broken first attempt does not become the mailbox');
{
  // Connecting hello@ before the Gmail API was switched on left an errored row
  // that the board kept reading as the mailbox, so a later clean connect still
  // reported the old failure. The connected row wins.
  const { db } = fresh();
  await db.run(
    `INSERT INTO mailboxes (id, address, transport, status, last_error, created_at)
     VALUES (?,?,?,?,?,?)`,
    ['mb_old', 'hello@kernel-collective.com', 'gmail', 'error',
     'Google refused the stored credentials for this mailbox.', '2026-12-02T11:59:07Z']);
  await db.run(
    `INSERT INTO mailboxes (id, address, transport, status, created_at)
     VALUES (?,?,?,?,?)`,
    ['mb_new', 'ryan@kernel-collective.com', 'gmail', 'connected', '2026-12-02T12:21:16Z']);

  const box = await mailbox(db);
  eq(box.id, 'mb_new', 'the connected mailbox is chosen over the older broken one');
  const status = await mailStatus(db, ENV);
  eq([status.connected, status.address], [true, 'ryan@kernel-collective.com'],
     'and that is what the board is told');

  // With nothing connected the error still surfaces, rather than reading as
  // "no mailbox" — the board shows lastError when there is one.
  await db.run("UPDATE mailboxes SET status = 'error' WHERE id = 'mb_new'");
  const broken = await mailStatus(db, ENV);
  eq(broken.status, 'error', 'an errored mailbox reports as errored');
  ok(broken.lastError, 'with a reason to show');
}

section('Connecting · the ways it goes wrong');
{
  const { db } = fresh();
  const google = fakeGoogle();
  await startConnect(db, ENV, { address: HELLO, clientId: 'c', clientSecret: 's', redirectUri: 'https://x/api/hq/oauth' });
  await threw(() => finishConnect(db, ENV, { code: 'c', state: 'not-the-state', redirectUri: 'https://x/api/hq/oauth' }, google.fetcher),
    /does not match/, 'a state that was never issued is refused');

  await db.run("UPDATE mailboxes SET connect_state_at = ?", [days(1)]);
  const stale = await db.get('SELECT connect_state s FROM mailboxes');
  await threw(() => finishConnect(db, ENV, { code: 'c', state: stale.s, redirectUri: 'https://x/api/hq/oauth' }, google.fetcher),
    /took too long/, 'a stale state is refused');
  ok(!(await db.get('SELECT connect_state s FROM mailboxes')).s, 'and it is cleared so it cannot be retried');

  const { db: db2 } = fresh();
  const noLabel = fakeGoogle({ labels: [{ id: 'Label_1', name: 'Something else' }] });
  await threw(() => connect(db2, noLabel), /No Gmail label/,
    'a missing label is named rather than quietly syncing the whole inbox');
  eq((await db2.get('SELECT status FROM mailboxes')).status, 'error', 'and the mailbox is left in error');

  const { db: db3 } = fresh();
  const noRefresh = fakeGoogle();
  noRefresh.fetcher = async (url, init) => {
    if (String(url).includes('oauth2.googleapis.com') && new URLSearchParams(init.body).get('grant_type') === 'authorization_code') {
      return jsonRes({ access_token: 'a', expires_in: 3599 });
    }
    return fakeGoogle().fetcher(url, init);
  };
  await threw(() => connect(db3, noRefresh), /no refresh token/,
    'a reissued grant with no refresh token is called out, not reported as connected');
}

// --------------------------------------------------------------------- sync
async function connected(seed = []) {
  const { db, sqlite } = fresh();
  sqlite.exec(`INSERT INTO leads (id, name, business, email, source, stage, created_at)
               VALUES ('lead_kettle','Tess Avery','Brass Kettle Roasting','tess@brasskettle.example','scan','call','${days(20)}')`);
  sqlite.exec(`INSERT INTO orgs (id, name, kind, email_domain) VALUES ('org_rivet','Rivet & Flax','client','rivetflax.example')`);
  sqlite.exec(`INSERT INTO leads (id, org_id, name, business, email, source, stage, created_at)
               VALUES ('lead_rivet','org_rivet','Sofie','Rivet & Flax','sofie@rivetflax.example','referral','negotiation','${days(30)}')`);
  const google = fakeGoogle(seed);
  await connect(db, google);
  return { db, google };
}

section('Sync · a first pull just sets the cursor');
{
  const { db } = fresh();
  const google = fakeGoogle();
  await connect(db, google);
  await db.run("UPDATE mailboxes SET cursor = NULL");
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq([out.initialised, out.messages], ['9100', 0], 'the cursor starts at now, nothing is back-filled');
}

section('Sync · mail lands on the right lead');
{
  const store = {
    m1: message({ id: 'm1', threadId: 't1', from: 'Tess Avery <tess@brasskettle.example>',
                  subject: 'Re: the pilot', date: days(1) }),
    m2: message({ id: 'm2', threadId: 't2', from: HELLO, to: ['sofie@rivetflax.example'],
                  subject: 'Revised proposal', date: days(2) }),
  };
  const { db, google } = await connected({ store, pages: [
    { historyId: '9200', history: [{ messagesAdded: [{ message: { id: 'm1' } }, { message: { id: 'm2' } }] }] },
  ] });

  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq([out.messages, out.events, out.threads, out.unassigned], [2, 2, 2, 0], 'both messages are taken in');
  eq(out.cursor, '9200', 'and the cursor moves');
  ok(google.calls.some((c) => c.includes('labelId=Label_7')), 'the sync is scoped to the label');

  eq((await db.get("SELECT lead_id FROM threads WHERE id='t1'")).lead_id, 'lead_kettle',
     'an inbound thread matches the lead by its own address');
  eq((await db.get("SELECT lead_id FROM threads WHERE id='t2'")).lead_id, 'lead_rivet',
     'an outbound thread matches by the company domain');
  eq((await db.get("SELECT direction FROM messages WHERE id='m2'")).direction, 'out',
     'mail from hello@ reads as outbound');

  const kettle = await db.get("SELECT * FROM v_lead_state WHERE id='lead_kettle'");
  eq([kettle.days_quiet, kettle.awaiting_reply], [1, 0], 'their reply resets the quiet clock');
  const timeline = await db.all("SELECT kind, text, at FROM notes WHERE lead_id='lead_kettle' ORDER BY at");
  eq(timeline.length, 1, 'their reply lands in the drawer timeline');
  ok(timeline[0].kind === 'mail' && timeline[0].text === 'Reply from tess@brasskettle.example: "Re: the pilot"',
     'as a mail note naming the sender and the subject');
  eq(timeline[0].at, days(1), 'dated when it was sent, not when it was imported');
  const rivet = await db.get("SELECT * FROM v_lead_state WHERE id='lead_rivet'");
  eq([rivet.awaiting_reply, rivet.days_since_out], [1, 2], 'our unanswered mail shows as awaiting a reply');

  const replay = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq([replay.messages, replay.skipped], [0, 0], 'a second sync with nothing new does nothing');
  const again = await ingest(db, [normalize(store.m1)], { selfAddresses: [HELLO] });
  eq([again.messages, again.skipped], [0, 1], 'and re-ingesting the same message writes nothing');
  eq((await db.get("SELECT count(*) c FROM events WHERE source='gmail'")).c, 2, 'one event per message, still');
}

section('Sync · a machine is not a reply');
{
  const store = {
    a1: message({ id: 'a1', threadId: 't9', from: 'tess@brasskettle.example', subject: 'Out of office',
                  date: days(1), headers: { 'Auto-Submitted': 'auto-replied' } }),
  };
  const { db, google } = await connected({ store, pages: [
    { historyId: '9300', history: [{ messagesAdded: [{ message: { id: 'a1' } }] }] } ] });
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq([out.messages, out.automated], [1, 1], 'the auto-reply is stored');
  eq((await db.get("SELECT automated FROM messages WHERE id='a1'")).automated, 'auto-submitted',
     'with the reason it was judged automatic');
  const lead = await db.get("SELECT * FROM v_lead_state WHERE id='lead_kettle'");
  eq(lead.last_in_at, null, 'it does not count as them being in touch');
  eq(lead.days_quiet, 20, 'so the lead stays as quiet as it was');
  ok(lead.last_in_any_at !== null, 'while still being visible as something that arrived');
  eq((await db.get("SELECT count(*) c FROM notes WHERE lead_id='lead_kettle'")).c, 0,
     'and it is kept out of the timeline entirely');

  eq(isAutomated({ 'list-unsubscribe': '<mailto:x>' }), 'mailing list', 'newsletters are caught');
  eq(isAutomated({ from: 'no-reply@stripe.example' }), 'no-reply sender', 'no-reply senders are caught');
  eq(isAutomated({ from: 'tess@brasskettle.example', subject: 'Re: hello' }), null,
     'an ordinary reply is not');
}

section('Sync · mail that matches nobody goes to triage');
{
  const store = {
    u1: message({ id: 'u1', threadId: 'tu', from: 'ari@unknown.example', subject: 'Partnership idea', date: days(1) }),
  };
  const { db, google } = await connected({ store, pages: [
    { historyId: '9400', history: [{ messagesAdded: [{ message: { id: 'u1' } }] }] } ] });
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq(out.unassigned, 1, 'an unknown sender is not guessed onto a lead');
  eq((await unassignedThreads(db)).length, 1, 'it waits in triage');
  const attention = await db.all("SELECT reason FROM v_attention WHERE reason='unassigned_mail'");
  eq(attention.length, 1, 'and it shows as something to deal with');

  const before = await db.get("SELECT count(*) c FROM events");
  await assignThread(db, 'tu', 'lead_kettle');
  eq((await db.get("SELECT count(*) c FROM events")).c, before.c,
     'assigning it rewrites no events — they hang off the thread');
  const lead = await db.get("SELECT * FROM v_lead_state WHERE id='lead_kettle'");
  eq(lead.days_quiet, 1, 'and the lead picks up the whole history at once');
  await threw(() => assignThread(db, 'tu', 'nope'), /no longer here/, 'assigning to a lead that is gone is refused');
}

section('Sync · when Google says no');
{
  const { db, google } = await connected({ historyStatus: 404 });
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq(out.cursorReset, true, 'a cursor older than Gmail keeps is reset rather than throwing');
  const box = await db.get('SELECT * FROM mailboxes');
  eq(box.status, 'connected', 'the mailbox stays usable');
  ok(/expired/.test(box.last_error), 'and the gap is reported rather than papered over');

  const { db: db2 } = await connected();
  const revoked = fakeGoogle({ tokenError: 'Token has been expired or revoked.' });
  await threw(() => syncMailbox(db2, ENV, { fetcher: revoked.fetcher }), /refused the token/,
    'a revoked refresh token fails loudly');
  eq((await db2.get('SELECT status FROM mailboxes')).status, 'needs_auth',
     'and the mailbox is marked as needing re-authorising');
}

section('Sync · pagination and caps');
{
  const store = {};
  for (let i = 1; i <= 4; i++) {
    store[`p${i}`] = message({ id: `p${i}`, threadId: `tp${i}`, from: `p${i}@unknown.example`,
                               subject: `Note ${i}`, date: days(i) });
  }
  const { db, google } = await connected({ store, pages: [
    { historyId: '9500', nextPageToken: 'page-2', history: [{ messagesAdded: [{ message: { id: 'p1' } }, { message: { id: 'p2' } }] }] },
    { historyId: '9600', history: [{ messagesAdded: [{ message: { id: 'p3' } }, { message: { id: 'p4' } }] }] },
  ] });
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq(out.messages, 4, 'a paged history is followed to the end');
  eq(out.cursor, '9600', 'and the cursor lands on the last page');
  ok(google.calls.some((c) => c.includes('pageToken=page-2')), 'using the page token Google gave');
}

section('Sync · staleness, and never taking the board down');
{
  const { db, google } = await connected();
  // A freshly connected mailbox has never synced, so the first board load pulls.
  const first = await syncIfStale(db, ENV, { fetcher: google.fetcher, minutes: 10 });
  eq(first.ran, true, 'a mailbox that has never synced pulls on the first board load');
  const soonAfter = await syncIfStale(db, ENV, { fetcher: google.fetcher, minutes: 10 });
  eq([soonAfter.ran, soonAfter.reason], [false, 'recent'], 'and is then left alone until it goes stale');
  await db.run("UPDATE mailboxes SET last_sync_at = ?", [days(1)]);
  eq((await syncIfStale(db, ENV, { fetcher: google.fetcher, minutes: 10 })).ran, true, 'a stale one runs');
  const broken = { fetcher: async () => { throw new Error('network down'); } };
  const out = await syncIfStale(db, { ...ENV }, { fetcher: broken.fetcher, minutes: 0 });
  eq([out.ran, out.reason], [false, 'error'], 'a mailbox that cannot be reached reports an error');
  ok(true, 'and does not throw, so the board still loads');

  const { db: nobox } = fresh();
  eq((await syncIfStale(nobox, ENV, { fetcher: google.fetcher })).reason, 'not connected',
     'with no mailbox at all it does nothing');
}

section('Through the API');
{
  const { db, google } = await connected();
  const status = (await respond({ method: 'POST', body: { action: 'mail-status' }, db, env: ENV })).body;
  eq([status.status, status.mail.connected, status.mail.label], ['ok', true, 'Kernel/HQ'], 'status comes back');
  ok(!JSON.stringify(status).includes('refresh-abc'), 'and never carries the credential');

  const sync = (await respond({ method: 'POST', body: { action: 'mail-sync' }, db, env: ENV, fetchImpl: google.fetcher })).body;
  eq(sync.status, 'ok', 'a manual sync runs through the router');

  const start = (await respond({ method: 'POST', db, env: ENV,
    body: { action: 'mail-connect', address: HELLO, clientId: 'c', clientSecret: 's' },
    request: new Request('https://kernel-collective.com/api/hq') })).body;
  ok(start.authorizeUrl.includes('redirect_uri=https%3A%2F%2Fkernel-collective.com%2Fapi%2Fhq%2Foauth'),
     'the redirect is built from the origin serving HQ');

  const threads = (await respond({ method: 'POST', body: { action: 'threads' }, db, env: ENV })).body;
  eq(threads.status, 'ok', 'triage is listable');
  const bad = await respond({ method: 'POST', body: { action: 'assign-thread', thread_id: 'x' }, db, env: ENV });
  eq(bad.status, 400, 'assigning with no lead is refused');

  // The two triage answers that were missing: make a lead out of the thread,
  // or say it was never one.
  const id = threads.threads[0]?.id;
  if (id) {
    const made = await respond({ method: 'POST', db, env: ENV, body: {
      action: 'lead-from-thread', thread_id: id, stage: 'nofit',
      lead: { name: 'Curious Person', email: 'curious@example.com' } } });
    eq(made.status, 200, 'a lead can be made from a thread');
    eq(made.body.lead.stage, 'nofit', 'and declined in the same move');
    const after = (await respond({ method: 'POST', body: { action: 'threads' }, db, env: ENV })).body;
    eq(after.threads.length, threads.threads.length - 1, 'the thread leaves triage with it');
  }
  const nope = await respond({ method: 'POST', body: { action: 'dismiss-thread' }, db, env: ENV });
  eq(nope.status, 400, 'dismissing nothing in particular is refused');
}

section('Triage has three answers, not one');
{
  const { db } = fresh();
  await db.run("INSERT INTO threads (id, subject, last_message_at) VALUES ('th_v','Partnership opportunity!!','2026-12-02T09:00:00Z')");
  await db.run(`INSERT INTO messages (id, thread_id, direction, from_email, subject, sent_at)
                VALUES ('m_v','th_v','in','sales@vendor.example','Partnership opportunity!!','2026-12-02T09:00:00Z')`);

  eq((await unassignedThreads(db)).length, 1, 'an unmatched thread starts in triage');
  eq((await db.all("SELECT 1 FROM v_attention WHERE reason='unassigned_mail'")).length, 1,
     'and asks to be dealt with');

  await dismissThread(db, 'th_v', 'ryan@kernel-collective.com');
  eq((await unassignedThreads(db)).length, 0, 'dismissing takes it out of triage');
  eq((await db.all("SELECT 1 FROM v_attention WHERE reason='unassigned_mail'")).length, 0,
     'and stops it asking again — the whole point');
  const gone = await db.get("SELECT * FROM threads WHERE id = 'th_v'");
  eq(gone.dismissed_by, 'ryan@kernel-collective.com', 'who decided is kept');
  ok(gone.dismissed_at, 'and when');
  eq((await dismissedThreads(db)).length, 1, 'it is still findable');
  eq((await db.get("SELECT count(*) AS n FROM events WHERE kind='thread.dismissed'")).n, 1,
     'the judgement is an event like everything else');

  await dismissThread(db, 'th_v', 'ryan@kernel-collective.com');
  eq((await dismissedThreads(db)).length, 1, 'dismissing twice is not two dismissals');

  await restoreThread(db, 'th_v');
  eq((await unassignedThreads(db)).length, 1, 'and a judgement can be revised');

  // A thread on a lead is the lead's mail history. Dismissal is not a way to
  // hide it.
  await db.run("INSERT INTO leads (id, name, source, stage) VALUES ('ld_v','Vendor','manual','new')");
  await assignThread(db, 'th_v', 'ld_v');
  await threw(() => dismissThread(db, 'th_v'), /belongs to a lead/,
              'a filed thread cannot be dismissed out from under its lead');
}

section('Replying to a thread that is nobody');
{
  const { db } = fresh();
  await db.run("INSERT INTO threads (id, subject, last_message_at) VALUES ('th_n','Quick question','2026-12-02T09:00:00Z')");
  await db.run(`INSERT INTO messages (id, thread_id, rfc822_id, direction, from_email, subject, sent_at)
                VALUES ('m_n','th_n','<ask@mail>','in','curious@example.com','Quick question','2026-12-02T09:00:00Z')`);

  const { replyDraft } = await import('../lib/mail-outbox.js');
  const row = await replyDraft(db, { thread_id: 'th_n', text: 'Not a fit for us, but good luck.',
                                     by: 'ryan@kernel-collective.com' });
  eq(row.lead_id, null, 'a reply needs no lead');
  eq([row.to_email, row.status], ['curious@example.com', 'draft'],
     'it answers the sender, and still waits to be approved');
  eq(row.in_reply_to, '<ask@mail>', 'and stays on the thread');

  const { outbox } = await import('../lib/mail-outbox.js');
  const listed = (await outbox(db))[0];
  eq(listed.business, null, 'the outbox carries no business for it');
  ok(listed.to_email, 'so the board falls back to the address');
}

section('The scan · what a message asks for');
{
  const code = (subject, text = '', headers = {}, files = []) => scanMail({ subject, text, headers, files }).code;
  eq(code('RFQ'), 'ask', 'the word RFQ');
  eq(code('need help', 'Do you have 2 x 8063-215 overhauled?'), 'ask', 'a part and a quantity, with no keyword');
  eq(code('Parts', 'PART\tQTY\tCOND\n8063-215\t2\tOH'), 'ask', 'a table row');
  eq(code('Parts', 'P/N 3214552'), 'ask', 'an all-digit part, when it is labelled');
  eq(code('Lunch', 'Friday?\nJo\n612-555-1234'), 'no-sign', 'a phone number is not a part');
  eq(code('Lunch', 'See you 12/28/2026 or 2026-12-29 at 24/7 Diner'), 'no-sign', 'nor is a date');
  eq(code('Hi', '', {}, ['image001.png']), 'no-sign', 'nor is a signature logo a parts list');
  eq(code('Hi', '', {}, ['needs.xlsx']), 'ask', 'a spreadsheet may be');
  eq(code('RFQ', 'PN 8063-215 qty 2', { 'list-unsubscribe': '<x>' }), 'automated-ask', 'a marketplace RFQ is not folded away');
  eq(code('Our new pricing', 'Save today', { 'list-unsubscribe': '<x>' }), 'automated', 'a newsletter is');
  eq(code('Automatic reply: RFQ', 'I am away', { 'auto-submitted': 'auto-replied' }), 'automated', 'and an out-of-office');
  eq(code('RE: RFQ', 'PN 8063-215 qty 2'), 'reply', 'a reply waits for a look');
  eq(code('Hello', 'Thanks\n\nOn Tue, Dec 22, 2026 Dan wrote:\n> RFQ 8063-215 qty 2'), 'no-sign', 'quoted text is not read');
  eq(code('Fwd: parts', '---------- Forwarded message\nFrom: Bo <b@c.example>\n\nqty 2 8063-215'), 'ask', 'unless it was forwarded');
  const data = (t) => Buffer.from(t).toString('base64url');
  eq(readBody({ mimeType: 'multipart/mixed', parts: [
    { mimeType: 'text/html', body: { data: data('<table><tr><td>8063-215</td><td>2</td></tr></table>') } },
    { mimeType: 'application/pdf', filename: 'list.pdf', body: { attachmentId: 'x' } } ] }).files, ['list.pdf'], 'files are named, not read');
  eq([triageGroup('no-sign', 'known'), triageGroup('ask', 'ignored'), triageGroup('automated', 'known'), triageGroup(null, null)],
     ['ask', 'other', 'other', 'check'], 'sender memory moves mail up or down, but never promotes a machine');
}

section('The scan · through the sync');
{
  const body = 'Secret words here. Do you have 2 x 8063-215 overhauled?';
  const m = message({ id: 's1', threadId: 'ts1', from: 'jo@unknown.example', subject: 'need help', date: days(1) });
  m.payload.mimeType = 'text/plain';
  m.payload.body = { data: Buffer.from(body).toString('base64url') };
  const { db, google } = await connected({ store: { s1: m }, pages: [
    { historyId: '9700', history: [
      { messagesAdded: [{ message: { id: 'deleted' } }] },
      { labelsAdded: [{ message: { id: 's1' }, labelIds: ['Label_7'] }, { message: { id: 'other' }, labelIds: ['STARRED'] }] } ] } ] });
  const out = await syncMailbox(db, ENV, { fetcher: google.fetcher });
  eq([out.messages, out.cursor], [1, '9700'], 'a hand-labelled message comes in, and a deleted one does not stop it');
  ok(!google.calls.some((c) => c.includes('/messages/other')), 'another label being added is ignored');
  const [thread] = await unassignedThreads(db);
  eq([thread.group, thread.scan_reason], ['ask', 'Names part 8063-215.'], 'triage says which group and why');
  ok(!JSON.stringify(await db.all('SELECT * FROM messages')).includes('Secret words'), 'the body is not stored');
}

section('The scan · sender memory');
{
  const store = {}, history = [];
  for (const n of [1, 2, 3]) {
    store[`d${n}`] = message({ id: `d${n}`, threadId: `td${n}`, from: 'pitch@vendor.example', subject: 'A quote for you', date: days(n) });
    history.push({ messagesAdded: [{ message: { id: `d${n}` } }] });
  }
  const { db, google } = await connected({ store, pages: [{ historyId: '9800', history }] });
  await syncMailbox(db, ENV, { fetcher: google.fetcher });
  await dismissThread(db, 'td1', USER);
  eq((await unassignedThreads(db)).map((t) => t.group), ['ask', 'ask'], 'one dismissal changes nothing');
  await dismissThread(db, 'td2', USER);
  eq((await unassignedThreads(db)).map((t) => [t.group, t.memory]), [['other', 'ignored']], 'two fold the sender away');
  await assignThread(db, 'td3', 'lead_kettle');
  await restoreThread(db, 'td2');
  eq((await unassignedThreads(db)).map((t) => [t.group, t.memory]), [['ask', 'known']], 'filing one brings the sender back');
}

section('Sync · a burst bigger than the cap is not lost');
{
  const store = {}, history = [];
  for (let i = 1; i <= 5; i++) {
    store[`b${i}`] = message({ id: `b${i}`, threadId: `tb${i}`, from: `b${i}@unknown.example`, date: days(1) });
    history.push({ id: String(9100 + i), messagesAdded: [{ message: { id: `b${i}` } }] });
  }
  // The first two are gone by the time they are read, and must not hold up the rest.
  delete store.b1; delete store.b2;
  const after = (n) => ({ historyId: '9900', history: history.slice(n) });
  const { db, google } = await connected({ store, pages: [after(0), after(2), after(4)] });
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const out = await syncMailbox(db, ENV, { fetcher: google.fetcher, limit: 2 });
    seen.push([out.messages, out.more, out.cursor]);
  }
  eq(seen, [[0, true, '9102'], [2, true, '9104'], [1, false, '9900']], 'each sync carries on where the last one stopped');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
