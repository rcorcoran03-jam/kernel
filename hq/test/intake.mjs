// Scan → lead → brief link → the public page.
//   node hq/test/intake.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { leadFromScan } from '../lib/intake.js';
import { issueLink, verifyLink, recordOpen, hashToken, siteUrl } from '../lib/brief.js';
import { briefPage } from '../lib/router.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
function fresh() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  return { sqlite, db: nodeAdapter(sqlite) };
}

const SCAN = {
  id: 'scan-001',
  input: { name: 'Tess Avery', email: 'tess@brasskettle.example', website: 'https://brasskettle.example',
           domain: 'brasskettle.example', room: 'Smoother operations',
           stuck: 'Every microlot gets re-planned by hand.', admire: 'Dogwood', tools: 'Spreadsheets, Square',
           team: 'Me and one part-timer', location: 'Minneapolis', describe: 'Small-batch roastery.' },
  brief: { business: 'Brass Kettle Roasting', summary: 'Three places to start.',
           opportunities: [{ title: 'Batch planning', category: 'Admin & Operations', prompted: [], why: 'w',
             build: 'b', experiment: 'e', effort: ['Low', 'l'], value: ['High', 'h'], validate: [], sources: [], top: true }] },
};
const RECORD = { createdAt: '2026-11-20T12:00:00Z', input: SCAN.input, brief: SCAN.brief };
const KV = { get: async (k) => (k === 'brief:scan-001' ? JSON.stringify(RECORD) : null) };
const USER = 'ryan@kernel-collective.example';
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER, SCAN_KV: KV,
  RESEND_API_KEY: 'test', FROM_EMAIL: 'Kernel <scan@notify.example>', NOTIFY_EMAIL: 'hello@kernel.example',
  ALLOWED_ORIGIN: 'https://kernel-collective.com,https://www.kernel-collective.com' };

section('Scan → board');
{
  const { db } = fresh();
  const lead = await leadFromScan(db, SCAN);
  eq([lead.source, lead.stage, lead.brief_status], ['scan', 'new', 'pending'],
     'a finished scan arrives as a new lead with a brief to review');
  eq(lead.business, 'Brass Kettle Roasting', 'the business name comes from the brief, which the input never has');
  eq(lead.brief_id, 'scan-001', 'the brief id is kept so HQ can read the stored record');
  const detail = (await respond({ method: 'GET', search: `?id=${lead.id}`, db, env: ENV })).body.lead;
  eq([detail.room, detail.admire, detail.message],
     ['Smoother operations', 'Dogwood', 'Small-batch roastery.'],
     'their own answers reach the drawer');
  eq(detail.stuck, 'Every microlot gets re-planned by hand.', 'including what keeps slipping');

  const again = await leadFromScan(db, SCAN);
  eq(again.id, lead.id, 'a retried submission returns the same lead');
  eq((await db.get('SELECT count(*) c FROM leads')).c, 1, 'and never a second card');

  const board = (await respond({ method: 'GET', db, env: ENV })).body;
  eq(board.leads[0].bs, 'pending', 'the card shows "brief to review" on the board');
  const attention = await db.all("SELECT reason FROM v_attention WHERE lead_id = ?", [lead.id]);
  ok(attention.some((r) => r.reason === 'brief_to_review'), 'and it wants attention');

  const other = await leadFromScan(db, { ...SCAN, id: 'scan-002',
    input: { ...SCAN.input, room: 'Other', room_other: 'Hiring without chaos', email: 'two@brasskettle.example' } });
  const otherDetail = (await respond({ method: 'GET', search: `?id=${other.id}`, db, env: ENV })).body.lead;
  eq(otherDetail.room, 'Hiring without chaos', 'an "Other" answer keeps what they typed');

  const shown = await leadFromScan(db, { ...SCAN, id: 'scan-003', status: 'none',
    input: { ...SCAN.input, email: 'three@brasskettle.example' } });
  eq(shown.brief_status, null, 'a brief the founder already saw is not queued for review');
}

section('Brief links');
{
  const { db } = fresh();
  const lead = await leadFromScan(db, SCAN);
  const sent = [];
  const fakeResend = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  const out = await respond({ method: 'POST', body: { action: 'send-brief', id: lead.id }, db, env: ENV, fetchImpl: fakeResend });
  eq(out.body.status, 'ok', 'the brief goes out');

  const mail = sent[0];
  eq(mail.to, ['tess@brasskettle.example'], 'to the person who asked for it');
  const link = (mail.text.match(/https:\/\/\S+/) || [])[0];
  ok(link && link.startsWith('https://kernel-collective.com/brief.html?id=scan-001&t='),
     'the email carries a link on the live site, not the brief text');
  ok(!mail.text.includes('Batch planning'), 'the brief itself is read on the page, not pasted into the mail');
  eq(siteUrl({ ALLOWED_ORIGIN: ENV.ALLOWED_ORIGIN }), 'https://kernel-collective.com',
     'the site URL comes from the origin the scan already allows');

  const token = new URL(link).searchParams.get('t');
  ok(token.length >= 40, 'the token is long enough not to guess');
  const stored = await db.get('SELECT * FROM brief_links WHERE lead_id = ?', [lead.id]);
  ok(!JSON.stringify(stored).includes(token), 'only the hash is stored, never the token');
  eq(stored.token_hash, await hashToken(token), 'and it is the hash of this token');

  ok(await verifyLink(db, 'scan-001', token), 'the token opens the brief');
  eq(await verifyLink(db, 'scan-001', token + 'x'), null, 'a tampered token does not');
  eq(await verifyLink(db, 'scan-002', token), null, 'and it is bound to its own brief');

  const second = await issueLink(db, await db.get('SELECT * FROM leads WHERE id = ?', [lead.id]));
  ok(await verifyLink(db, 'scan-001', second.token), 'a reissued link works');
  eq(await verifyLink(db, 'scan-001', token), null, 'and the one before it stops working');

  await db.run("UPDATE brief_links SET expires_at = '2020-01-01T00:00:00Z' WHERE revoked_at IS NULL");
  eq(await verifyLink(db, 'scan-001', second.token), null, 'an expired link stops working');

  eq((await respond({ method: 'POST', body: { action: 'send-brief', id: lead.id }, db, env: ENV, fetchImpl: fakeResend })).status,
     400, 'a second send is refused');
  eq(sent.length, 1, 'and nothing leaves the building twice');
}

section('The public brief page');
{
  const { db } = fresh();
  const lead = await leadFromScan(db, SCAN);
  const { token } = await issueLink(db, await db.get('SELECT * FROM leads WHERE id = ?', [lead.id]));
  const call = (qs, overrides = {}) => briefPage({
    search: qs, db, env: { ...ENV, ...overrides },
    request: new Request('https://kernel-collective.com/api/brief' + qs),
  });

  const good = (await call(`?id=scan-001&t=${encodeURIComponent(token)}`)).body;
  eq(good.status, 'ok', 'a valid link loads the brief');
  eq(good.brief.business, 'Brass Kettle Roasting', 'with the stored brief');
  eq(good.createdAt, '2026-11-20T12:00:00Z', 'and the date the page prints');
  eq(good.preview, undefined, 'the founder sees no preview banner');
  eq((await db.get("SELECT count(*) c FROM events WHERE kind='brief.opened'")).c, 1, 'the open is logged');

  await call(`?id=scan-001&t=${encodeURIComponent(token)}`);
  eq((await db.get("SELECT count(*) c FROM events WHERE kind='brief.opened'")).c, 1,
     'a refresh on the same day does not log again');

  const bad = await call('?id=scan-001&t=wrong', { HQ_ALLOW_UNGUARDED: '', HQ_DEV_USER: '' });
  eq(bad.status, 404, 'a wrong token is refused');
  eq(bad.body.message.includes('expired'), true, 'with one answer that reveals nothing');
  const guessed = await call('?id=does-not-exist&t=wrong', { HQ_ALLOW_UNGUARDED: '', HQ_DEV_USER: '' });
  eq(guessed.body.message, (await call('?id=scan-001&t=wrong', { HQ_ALLOW_UNGUARDED: '', HQ_DEV_USER: '' })).body.message,
     'a guessed id and a wrong token read identically');

  const preview = (await call('?id=scan-001')).body;
  eq([preview.status, preview.preview], ['ok', true], 'Kernel can preview it signed in, before sending');
  eq((await db.get("SELECT count(*) c FROM events WHERE kind='brief.opened'")).c, 1,
     'and a preview is not counted as the founder opening it');

  const gone = await call('?id=scan-404', { SCAN_KV: { get: async () => null } });
  eq(gone.status, 404, 'an expired KV record is a clean 404');
  eq((await call('?id=scan-001')).body.status, 'ok', 'preview still works without a token');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
