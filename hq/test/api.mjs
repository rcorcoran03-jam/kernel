// What the board depends on. Fresh in-memory database per section.
//   node hq/test/api.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { totals, score } from '../lib/proposals.js';
import { recordEvent } from '../lib/events.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
const SEED = fileURLToPath(new URL('../seed/demo.sql', import.meta.url));
function fresh(withSeed = false) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  if (withSeed) sqlite.exec(readFileSync(SEED, 'utf8'));
  return { sqlite, db: nodeAdapter(sqlite) };
}

const USER = 'ryan@kernel-collective.example';
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER };
const call = (db, method, body = {}, search = '', env = ENV, fetchImpl) =>
  respond({ method, body, search, db, env, fetchImpl });

// ------------------------------------------------------------------ the gate
section('Access · the board is told why, not just no');
{
  const { db } = fresh();
  eq((await call(db, 'GET', {}, '', {})).body.reason, 'not_configured', 'no Access settings reads as not_configured');
  const configured = { ACCESS_TEAM_DOMAIN: 'kernel.cloudflareaccess.com', ACCESS_AUD: 'a'.repeat(64), ACCESS_EMAILS: USER };
  const out = await call(db, 'GET', {}, '', configured);
  eq(out.status, 401, 'a request with no Access token is refused');
  eq(out.body.reason, 'no_signin', 'and reads as no_signin');
  eq((await call(db, 'GET')).status, 200, 'the local bypass needs both variables set');
}

// -------------------------------------------------------------------- test leads
section('Test leads · marked on the board, overridable, never hidden');
{
  const { db } = fresh();
  const add = async (lead) => (await call(db, 'POST', { action: 'create', lead })).body.lead;
  const cases = [
    [{ business: 'Vega Ceramics (TEST)' }, true], [{ name: "marcy o'donnel TEST 2026-12-17" }, true],
    [{ name: 'Push Test' }, true], [{ name: 'Ryan', email: 'ryan+test2@mail.example' }, true],
    [{ name: 'Ryan', email: 'ryan+hqtest@mail.example' }, true],
    [{ business: 'Contest Kitchen' }, false], [{ business: 'Latest Greatest', email: 'hi@testkitchen.example' }, false],
  ];
  for (const [lead, want] of cases) eq((await add(lead)).test, want, JSON.stringify(lead));
  const board = async () => (await call(db, 'GET')).body.leads;
  eq((await board()).length, cases.length, 'every test lead is still on the board');
  eq((await board()).filter((l) => l.x).length, 5, 'and carries the mark the dashboard reads');
  const prep = await add({ business: 'Test Prep Co' });
  const tag = (tags) => call(db, 'POST', { action: 'update', id: prep.id, fields: { tags } });
  eq((await tag(['Referral', 'not-test'])).body.lead.test, false, 'a real business that trips the guess can be put right');
  eq((await tag(['test'])).body.lead.test, true, 'and any lead can be marked by hand');
}

// ------------------------------------------------------------------- the board
section('Board · shapes the front end already expects');
{
  const { db } = fresh(true);
  const out = (await call(db, 'GET')).body;
  eq(out.status, 'ok', 'GET /api/hq answers ok');
  eq(out.user, USER, 'the signed-in email comes back');
  ok(out.stages.length === 12 && out.stages[0][0] === 'new', 'stages arrive as [id, label] in ladder order');
  const card = out.leads.find((l) => l.id === 'lead_kettle');
  eq([card.n, card.b, card.s, card.src, card.bs], ['Tess Avery', 'Brass Kettle Roasting', 'call', 'scan', 'sent'],
     'a card carries the short keys the board reads');
  ok(card.u && /^\d{4}-\d{2}-\d{2}T/.test(card.u), 'updated_at is ISO so the browser parses it as UTC');
  const rivet = out.leads.find((l) => l.id === 'lead_rivet');
  eq(rivet.p, [6000, 9000, 0], 'the proposal reaches the card as [fixed, ceiling, earned]');
  ok(out.leads[0].u >= out.leads[out.leads.length - 1].u, 'the board comes back most-recent first');
}

section('Board · the drawer');
{
  const { db } = fresh(true);
  const out = (await call(db, 'GET', {}, '?id=lead_kettle')).body;
  eq(out.lead.nextStep, { text: 'Book the follow-up call', due: (await db.get("SELECT due_date d FROM leads WHERE id='lead_kettle'")).d },
     'nextStep is the object the drawer edits');
  eq(out.lead.room, 'More time with the roaster instead of the spreadsheet.', 'scan intake answers are spread onto the lead');
  eq(out.lead.notes.length, 3, 'the timeline comes back oldest first');
  eq(out.lead.notes[0].kind, 'system', 'including the system note that opens it');
  eq((await call(db, 'GET', {}, '?id=nope')).status, 404, 'an unknown lead is a 404, not a crash');
}

// -------------------------------------------------------------- create, update
section('Leads · create');
{
  const { db } = fresh();
  const made = (await call(db, 'POST', { action: 'create', lead: {
    name: 'Ada Pruitt', business: 'Loomwork Bindery', email: 'ada@loomwork.example',
    website: 'loomwork.example', source: 'referral', message: 'Met at the market.',
  } })).body;
  eq(made.status, 'ok', 'a lead is created');
  eq([made.lead.stage, made.lead.source], ['new', 'referral'], 'it starts at new with its source');
  eq(made.lead.message, 'Met at the market.', 'the intake message is kept');
  eq(made.lead.notes.length, 1, 'the timeline opens with one note');
  const org = await db.get("SELECT * FROM orgs WHERE lower(email_domain)='loomwork.example'");
  ok(org && org.name === 'Loomwork Bindery', 'a company is matched from the email domain for the mail layer');
  ok(await db.get("SELECT id FROM people WHERE lower(email)='ada@loomwork.example'"), 'and a person record exists');

  const personal = (await call(db, 'POST', { action: 'create', lead: {
    name: 'Jo Hart', business: 'Hart Pottery', email: 'jo.hart@gmail.com', source: 'contact' } })).body;
  eq(personal.status, 'ok', 'a personal address still creates the lead');
  eq(await db.get("SELECT id FROM orgs WHERE lower(email_domain)='gmail.com'"), undefined,
     'but gmail.com never becomes a company');
  eq((await call(db, 'POST', { action: 'create', lead: { email: 'x@y.example' } })).status, 400,
     'a lead with no name and no business is refused');
}

section('Leads · stage moves are logged, and furthest is derived');
{
  const { db } = fresh(true);
  const moved = (await call(db, 'POST', { action: 'update', id: 'lead_kettle', fields: { stage: 'signed' } })).body;
  eq(moved.lead.stage, 'signed', 'the card moves');
  eq(moved.lead.notes.at(-1).text, 'Moved to Contract signed.', 'the move shows in the timeline');
  ok(await db.get("SELECT id FROM events WHERE lead_id='lead_kettle' AND kind='stage.set' AND json_extract(payload_json,'$.stage')='signed'"),
     'and in the event log');

  const parked = (await call(db, 'POST', { action: 'update', id: 'lead_kettle', fields: { stage: 'paused' } })).body;
  eq(parked.lead.stage, 'paused', 'it can be parked');
  eq(parked.lead.furthest, 'signed', 'parking it does not erase that it once signed');

  eq((await call(db, 'POST', { action: 'update', id: 'lead_kettle', fields: { stage: 'nowhere' } })).status, 400,
     'an invented stage is refused');
  eq((await call(db, 'POST', { action: 'update', id: 'lead_kettle',
    fields: { nextStep: { text: 'Call', due: '12/01/2026' } } })).status, 400, 'a malformed due date is refused');
  const saved = (await call(db, 'POST', { action: 'update', id: 'lead_kettle',
    fields: { nextStep: { text: 'Call Tess', due: '2026-12-01' } } })).body;
  eq(saved.lead.nextStep, { text: 'Call Tess', due: '2026-12-01' }, 'a good one is kept');
}

// ----------------------------------------------------------------- proposals
section('Proposals · the money matches the board');
{
  const P = { discovery: 1000, credit: false, lab: 5000, targets: [
    { kind: 'number', baseline: 9, target: 4, months: [8, 6, 4], amount: 750 },      // met
    { kind: 'number', baseline: 55, target: 90, months: [null, null, 73], amount: 750 }, // halfway
    { kind: 'number', baseline: 20, target: 80, months: [null, null, 25], amount: 750 }, // missed
    { kind: 'done', done: true, amount: 750 },
  ] };
  eq(score(P.targets[0]).level, 'met', 'a target reached at review pays in full');
  eq(score(P.targets[1]).pay, 375, 'halfway pays half');
  eq(score(P.targets[2]).pay, 0, 'below halfway pays nothing');
  const t = totals(P);
  eq([t.fixed, t.ceiling, t.earned], [6000, 9000, 1875], 'fixed, ceiling and earned');
  eq(totals({ discovery: 1000, credit: true, lab: 5000, targets: [] }).fixed, 5000,
     'crediting discovery takes it out of the fixed fee');
}

section('Proposals · the revision rule, without the board knowing');
{
  const { db } = fresh(true);
  const P = JSON.parse((await db.get("SELECT body_json b FROM document_versions WHERE id='dv_rivet_1'")).b);
  P.lab = 6000;
  await call(db, 'POST', { action: 'update', id: 'lead_rivet', fields: { proposal: P } });
  eq((await db.get("SELECT count(*) c FROM document_versions WHERE document_id='doc_rivet'")).c, 1,
     'editing a draft stays on version 1');
  eq((await db.get("SELECT total_cents c FROM document_versions WHERE id='dv_rivet_1'")).c, 1000000,
     'and the stored ceiling follows the edit (6000 + 1000 fixed, 3000 in bonuses)');

  P.status = 'issued';
  await call(db, 'POST', { action: 'update', id: 'lead_rivet', fields: { proposal: P } });
  eq((await db.get("SELECT status s FROM document_versions WHERE id='dv_rivet_1'")).s, 'approved',
     'issuing it freezes the version');
  let threw = false;
  try { await db.run("UPDATE document_versions SET total_cents=1 WHERE id='dv_rivet_1'"); }
  catch (e) { threw = /immutable/.test(e.message); }
  ok(threw, 'the database refuses to edit an issued proposal');

  P.lab = 7000; P.status = 'draft';
  await call(db, 'POST', { action: 'update', id: 'lead_rivet', fields: { proposal: P } });
  const versions = await db.all("SELECT version, status FROM document_versions WHERE document_id='doc_rivet' ORDER BY version");
  eq(versions.map((v) => [v.version, v.status]), [[1, 'approved'], [2, 'draft']],
     'the next change opens a fresh draft copied forward');
  const detail = (await call(db, 'GET', {}, '?id=lead_rivet')).body.lead;
  eq(detail.proposal.lab, 7000, 'the drawer sees the newest version');
}

// --------------------------------------------------------------------- notes
section('Notes and AI');
{
  const { db } = fresh(true);
  eq((await call(db, 'POST', { action: 'note', id: 'lead_kettle', text: '   ' })).status, 400,
     'an empty note is refused');
  await call(db, 'POST', { action: 'note', id: 'lead_kettle', text: 'Left a voicemail.', kind: 'call' });
  const last = (await call(db, 'GET', {}, '?id=lead_kettle')).body.lead.notes.at(-1);
  eq([last.kind, last.by], ['call', USER], 'a note records its kind and who wrote it');

  const fakeClaude = async (url) => url.includes('api.anthropic.com')
    ? new Response(JSON.stringify({ content: [{ type: 'text', text: 'Open with the microlot problem.' }], stop_reason: 'end_turn' }), { status: 200 })
    : new Response('no', { status: 404 });
  const out = await call(db, 'POST', { action: 'ai', id: 'lead_kettle', task: 'prep', prompt: 'keep it short' },
    '', { ...ENV, ANTHROPIC_API_KEY: 'test', SCAN_MODEL: 'claude-sonnet-5-5' }, fakeClaude);
  eq(out.body.status, 'ok', 'call prep is written');
  ok(out.body.note.text.startsWith('Call prep:\n'),
     'with the exact prefix the board strips when you copy it');
  eq((await call(db, 'POST', { action: 'ai', id: 'lead_kettle', task: 'guess' }, '',
    { ...ENV, ANTHROPIC_API_KEY: 'test' }, fakeClaude)).status, 400, 'an unknown task is refused');
}

// -------------------------------------------------------------------- briefs
section('Briefs · sending the reviewed brief');
{
  const { db } = fresh(true);
  const record = { brief: { business: 'Halden Property Group', summary: 'Three places to start.',
    opportunities: [{ title: 'Tenant intake', category: 'Admin', prompted: [], why: 'w', build: 'b',
      experiment: 'e', effort: ['low', 'l'], value: ['high', 'h'], validate: [], sources: [], top: true }] },
    input: { name: 'Owen Brandt', email: 'owen@halden.example' } };
  const kv = { get: async (k) => (k === 'brief:hp-002' ? JSON.stringify(record) : null) };
  const sent = [];
  const fakeResend = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
  const env = { ...ENV, SCAN_KV: kv, RESEND_API_KEY: 'test', FROM_EMAIL: 'Kernel <scan@notify.example>',
    NOTIFY_EMAIL: 'hello@kernel.example', ALLOWED_ORIGIN: 'https://kernel-collective.com' };

  const out = await call(db, 'POST', { action: 'send-brief', id: 'lead_halden' }, '', env, fakeResend);
  eq(out.body.status, 'ok', 'the brief goes out');
  eq(sent[0].to, ['owen@halden.example'], 'to the person who asked for it');
  ok(/https:\/\/\S+\/brief\.html\?id=hp-002&t=/.test(sent[0].text),
     'carrying a tokenised link to the brief page');
  ok(!sent[0].text.includes('Tenant intake'), 'and not the brief text itself');
  eq((await db.get("SELECT brief_status s FROM leads WHERE id='lead_halden'")).s, 'sent', 'the lead records it');
  const timeline = (await call(db, 'GET', {}, '?id=lead_halden')).body.lead.notes;
  eq(timeline.at(-1).kind, 'brief', 'and the timeline shows it');

  const again = await call(db, 'POST', { action: 'send-brief', id: 'lead_halden' }, '', env, fakeResend);
  eq(again.status, 400, 'a second send is refused');
  eq(sent.length, 1, 'and nothing leaves the building twice');

  const nokey = await call(db, 'POST', { action: 'send-brief', id: 'lead_kettle' }, '',
    { ...ENV, SCAN_KV: kv }, fakeResend);
  eq(nokey.status, 400, 'a lead whose brief already went is refused too');
}

// ------------------------------------------------------------------- derived
section('Derived · what wants attention');
{
  const { db } = fresh(true);
  const rows = await db.all('SELECT reason, lead_id, age_days FROM v_attention ORDER BY reason');
  const reasons = rows.map((r) => r.reason);
  ok(reasons.includes('due'), 'an overdue next step is flagged');
  ok(reasons.includes('brief_to_review'), 'an unsent brief is flagged');
  ok(reasons.includes('going_quiet'), 'a lead with no contact in 14 days is flagged');
  ok(!rows.some((r) => r.lead_id === 'lead_northline'), 'alumni are left out of all of it');
  ok(rows.every((r) => r.age_days >= 0), 'nothing is flagged before it is due');
}

section('Events are append-only');
{
  const { db } = fresh(true);
  await recordEvent(db, { kind: 'demo.opened', source: 'access-logs', source_key: 'a1', lead_id: 'lead_kettle' });
  await recordEvent(db, { kind: 'demo.opened', source: 'access-logs', source_key: 'a1', lead_id: 'lead_kettle' });
  eq((await db.get("SELECT count(*) c FROM events WHERE source='access-logs'")).c, 1, 'a replay writes once');
  let u = false, d = false;
  try { await db.run("UPDATE events SET kind='x' WHERE source_key='a1'"); } catch { u = true; }
  try { await db.run("DELETE FROM events WHERE source_key='a1'"); } catch { d = true; }
  ok(u && d, 'update and delete are both refused');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
