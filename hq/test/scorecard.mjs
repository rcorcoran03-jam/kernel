// Outcome measurement: the terms frozen, the readings outside them.
//   node hq/test/scorecard.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { totals, postSigningChanges, levelAt } from '../lib/proposals.js';
import { scorecardFor, recordReading, setHandoff, invoiceReview, readingsDue, applyProposal } from '../lib/scorecard.js';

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
  sqlite.exec(`INSERT INTO leads (id, name, business, email, source, stage)
               VALUES ('lead_1','Sofie','Rivet & Flax','sofie@rivetflax.example','lab-inquiry','signed')`);
  return { sqlite, db: nodeAdapter(sqlite) };
}
const USER = 'ryan@kernel-collective.example';
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER };
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

const PROPOSAL = () => ({
  status: 'draft', discovery: 1000, credit: false, lab: 5000, reviewDays: 90, handoff: '',
  targets: [
    { label: 'Weekly hours on admin', short: 'Admin hours', unit: 'hrs', kind: 'number',
      baseline: 9, target: 4, months: [null, null, null], amount: 750, source: "Owner's time log" },
    { label: 'Balances paid in full before the event', short: 'Paid on time', unit: '%', kind: 'number',
      baseline: 55, target: 90, months: [null, null, null], amount: 750, source: 'Booking system' },
    { label: 'Bookings through the new system', short: 'Through the system', unit: '%', kind: 'number',
      baseline: 20, target: 80, months: [null, null, null], amount: 750, source: 'Booking system' },
    { label: 'Teach one: the team makes a change on their own', short: 'Teach one', unit: '',
      kind: 'done', done: false, amount: 750, source: 'Month-3 review' },
  ],
});

async function issued(db) {
  const P = PROPOSAL();
  await applyProposal(db, 'lead_1', P, USER);
  P.status = 'issued';
  await applyProposal(db, 'lead_1', P, USER);
  return P;
}

section('Issuing a proposal opens the scorecard');
{
  const { db } = fresh();
  await issued(db);
  const card = await scorecardFor(db, 'lead_1');
  ok(card, 'a scorecard exists once the proposal is issued');
  eq([card.fixed, card.maxBonus], [6000, 3000], 'the fee and the bonus ceiling are copied');
  eq(card.targets.length, 4, 'with every target');
  eq([card.targets[0].label, card.targets[0].baseline, card.targets[0].target, card.targets[0].unit, card.targets[0].source],
     ['Weekly hours on admin', 9, 4, 'hrs', "Owner's time log"],
     'carrying its baseline, target, unit and where the number comes from');
  eq(card.targets.every((t) => t.level === 'open'), true, 'nothing is scored yet');

  const versions = await db.all("SELECT version, status FROM document_versions");
  eq(versions, [{ version: 1, status: 'approved' }], 'and the signed version stands alone');

  // Re-issuing is not a second agreement.
  const P = PROPOSAL(); P.status = 'issued';
  await applyProposal(db, 'lead_1', P, USER);
  eq((await db.get('SELECT count(*) c FROM scorecards')).c, 1, 'saving it again opens no second scorecard');
}

section('The bug this exists to fix');
{
  const { db } = fresh();
  const P = await issued(db);

  // Typing a month-1 reading into the issued proposal used to open a v2 draft
  // that differed from the version the client agreed to.
  P.targets[0].months[0] = 8;
  const out = await applyProposal(db, 'lead_1', P, USER);
  eq(out.routed, 'scorecard', 'a save that only carries a reading is routed to the scorecard');
  eq(out.recorded, 1, 'and the reading is recorded');
  const versions = await db.all('SELECT version, status FROM document_versions ORDER BY version');
  eq(versions, [{ version: 1, status: 'approved' }],
     'the signed agreement is not forked, revised, or touched at all');
  eq(JSON.parse((await db.get('SELECT body_json b FROM document_versions')).b).targets[0].months,
     [null, null, null], 'and still says what it said when it was signed');
  const card = await scorecardFor(db, 'lead_1');
  eq(card.targets[0].months, [8, null, null], 'while the scorecard carries the measurement');

  // A term change is still a revision.
  const changed = JSON.parse(JSON.stringify(P)); changed.lab = 7000; changed.status = 'draft';
  const revised = await applyProposal(db, 'lead_1', changed, USER);
  eq(revised.routed, 'document', 'changing the fee is a revision, not a measurement');
  eq((await db.all('SELECT version, status FROM document_versions ORDER BY version')).length, 2,
     'which opens a fresh draft as before');
}

section('postSigningChanges · what counts as a measurement');
{
  const signed = PROPOSAL();
  eq(postSigningChanges(signed, PROPOSAL()), { readings: [] }, 'an identical save changes nothing');

  const withReading = PROPOSAL(); withReading.targets[1].months[2] = 73;
  eq(postSigningChanges(signed, withReading).readings, [{ position: 1, period: 3, value: 73 }],
     'a month-3 number is a reading');

  const withDone = PROPOSAL(); withDone.targets[3].done = true;
  eq(postSigningChanges(signed, withDone).readings, [{ position: 3, period: 3, done: true }],
     'a done target is a reading too');

  const withHandoff = PROPOSAL(); withHandoff.handoff = '2026-12-01';
  eq(postSigningChanges(signed, withHandoff).handoff, '2026-12-01', 'the hand-off date is post-signing');

  const reworded = PROPOSAL(); reworded.targets[0].label = 'Hours on admin each week';
  eq(postSigningChanges(signed, reworded), null, 'rewording a target is a revision');
  const repriced = PROPOSAL(); repriced.targets[0].amount = 900;
  eq(postSigningChanges(signed, repriced), null, 'repricing a bonus is a revision');
  const removed = PROPOSAL(); removed.targets.pop();
  eq(postSigningChanges(signed, removed), null, 'dropping a target is a revision');
  const reordered = { targets: signed.targets, lab: 5000, discovery: 1000, credit: false, reviewDays: 90, handoff: '', status: 'draft' };
  eq(postSigningChanges(signed, reordered), { readings: [] }, 'the order of the keys is not a change');
}

section('Readings');
{
  const { db } = fresh();
  await issued(db);
  let card = await scorecardFor(db, 'lead_1');
  const admin = card.targets[0], teach = card.targets[3];

  eq((await recordReading(db, { targetId: admin.id, period: 1, value: 8, user: USER })).recorded, true,
     'a reading is recorded');
  eq((await recordReading(db, { targetId: admin.id, period: 1, value: 8, user: USER })).reason, 'unchanged',
     'the same number again is the same reading, not a correction');
  const fix = await recordReading(db, { targetId: admin.id, period: 1, value: 7, note: 'client re-counted', user: USER });
  eq([fix.recorded, fix.corrected], [true, true], 'a different number is a correction');
  eq((await db.get('SELECT count(*) c FROM readings WHERE target_id = ? AND period = 1', [admin.id])).c, 2,
     'both are kept');
  card = await scorecardFor(db, 'lead_1');
  eq(card.targets[0].months[0], 7, 'and the latest one counts');

  let blocked = false;
  try { await db.run('UPDATE readings SET value = 1'); } catch { blocked = true; }
  let deleted = false;
  try { await db.run('DELETE FROM readings'); } catch { deleted = true; }
  ok(blocked && deleted, 'readings cannot be edited or deleted');

  await threw(() => recordReading(db, { targetId: admin.id, period: 4, value: 1, user: USER }),
    /month 1, 2 or 3/, 'there is no month 4');
  await threw(() => recordReading(db, { targetId: admin.id, period: 1, value: 'soon', user: USER }),
    /needs a number/, 'a number target needs a number');
  await threw(() => recordReading(db, { targetId: teach.id, period: 3, value: 5, user: USER }),
    /done or not done/, 'a done target is not a number');
  await threw(() => recordReading(db, { targetId: 'nope', period: 1, value: 1, user: USER }),
    /no longer here/, 'an unknown target is refused');
}

section('Scoring · pace is not payment');
{
  const { db } = fresh();
  await issued(db);
  const t = (await scorecardFor(db, 'lead_1')).targets;

  await recordReading(db, { targetId: t[0].id, period: 1, value: 4, user: USER });   // already at target
  let card = await scorecardFor(db, 'lead_1');
  eq([card.targets[0].pace, card.targets[0].level, card.targets[0].pay], ['met', 'open', 0],
     'month 1 at target shows pace but pays nothing yet');
  eq(card.earned, 0, 'and the scorecard has earned nothing');

  await recordReading(db, { targetId: t[0].id, period: 3, value: 4, user: USER });    // met
  await recordReading(db, { targetId: t[1].id, period: 3, value: 73, user: USER });   // halfway (55→90)
  await recordReading(db, { targetId: t[2].id, period: 3, value: 25, user: USER });   // missed (20→80)
  await recordReading(db, { targetId: t[3].id, period: 3, done: true, user: USER });  // done
  card = await scorecardFor(db, 'lead_1');
  eq(card.targets.map((x) => [x.level, x.pay]), [['met', 750], ['half', 375], ['missed', 0], ['met', 750]],
     'month 3 settles each target');
  eq(card.earned, 1875, 'and the earned total is the sum of what the rule pays');

  // The same numbers through the board's own rule, which the client proposal renders.
  const asProposal = { discovery: 1000, credit: false, lab: 5000, targets: [
    { kind: 'number', baseline: 9, target: 4, months: [4, null, 4], amount: 750 },
    { kind: 'number', baseline: 55, target: 90, months: [null, null, 73], amount: 750 },
    { kind: 'number', baseline: 20, target: 80, months: [null, null, 25], amount: 750 },
    { kind: 'done', done: true, amount: 750 }] };
  eq(totals(asProposal).earned, card.earned, 'the scorecard and the proposal page agree on the number');
  eq(levelAt({ baseline: 9, target: 4 }, 6.5), 'half', 'halfway is halfway when the target goes down too');
}

section('Asking · the failure mode is nobody asking');
{
  const { db } = fresh();
  await issued(db);
  eq((await readingsDue(db)).length, 0, 'with no hand-off date nothing is due');
  eq((await db.all("SELECT * FROM v_attention WHERE reason='reading_due'")).length, 0,
     'and nothing is on the Today screen');

  await setHandoff(db, { leadId: 'lead_1', date: day(35), user: USER });
  let due = await readingsDue(db);
  eq(due.map((d) => d.period), [1], 'thirty-five days after hand-off, month 1 is due');
  eq([due[0].recorded, due[0].targets], [0, 4], 'with nothing recorded of four targets');
  const attention = await db.all("SELECT * FROM v_attention WHERE reason='reading_due'");
  eq(attention.length, 1, 'and it reaches the Today screen');
  ok(/month 1 readings due/.test(attention[0].detail), `saying what is wanted (${attention[0].detail})`);

  const card = await scorecardFor(db, 'lead_1');
  eq(card.reviewOn, new Date(Date.parse(day(35)) + 90 * 864e5).toISOString().slice(0, 10),
     'the review date is ninety days after hand-off');
  for (const t of card.targets) {
    await recordReading(db, { targetId: t.id, period: 1, value: 1, done: true, user: USER });
  }
  eq((await readingsDue(db)).length, 0, 'once every target has a month-1 number it stops asking');

  await setHandoff(db, { leadId: 'lead_1', date: day(95), user: USER });
  eq((await readingsDue(db)).map((d) => d.period), [2, 3], 'past ninety days, the periods still missing are due');
  const notes = await db.all("SELECT text FROM notes WHERE lead_id='lead_1' AND kind='system'");
  ok(notes.some((n) => /Readings due at 30, 60 and 90 days/.test(n.text)),
     'setting the hand-off says when the readings are wanted');
}

section('The review is the invoice');
{
  const { db } = fresh();
  await issued(db);
  await setHandoff(db, { leadId: 'lead_1', date: day(95), user: USER });
  const t = (await scorecardFor(db, 'lead_1')).targets;

  await threw(() => invoiceReview(db, { leadId: 'lead_1', user: USER }), /no month-3 reading/,
    'a review cannot be scored while a target has no month-3 number');

  await recordReading(db, { targetId: t[0].id, period: 3, value: 4, user: USER });
  await recordReading(db, { targetId: t[1].id, period: 3, value: 73, user: USER });
  await recordReading(db, { targetId: t[2].id, period: 3, value: 25, user: USER });
  await recordReading(db, { targetId: t[3].id, period: 3, done: false, user: USER });

  const out = await invoiceReview(db, { leadId: 'lead_1', user: USER });
  eq(out.scorecard.earned, 1125, 'the earned bonus is scored');
  const invoice = await db.get(
    `SELECT v.* FROM documents d JOIN document_versions v ON v.document_id = d.id WHERE d.kind = 'invoice'`);
  eq([invoice.status, invoice.total_cents], ['draft', 112500], 'an invoice is drafted, not issued');
  const lines = JSON.parse(invoice.body_json).lines;
  eq(lines.map((l) => [l.label, l.amount_cents]),
     [['Admin hours — met', 75000], ['Paid on time — halfway', 37500],
      ['Through the system — not reached', 0], ['Teach one — not reached', 0]],
     'with a line per target saying how it went');
  ok(out.scorecard.closedAt, 'the scorecard is closed');
  await threw(() => invoiceReview(db, { leadId: 'lead_1', user: USER }), /already been scored/,
    'and cannot be scored twice');
  eq((await readingsDue(db)).length, 0, 'a closed scorecard stops asking for readings');
}

section('Through the API');
{
  const { db } = fresh();
  await issued(db);
  const read = (await respond({ method: 'POST', body: { action: 'scorecard', id: 'lead_1' }, db, env: ENV })).body;
  eq([read.status, read.scorecard.targets.length], ['ok', 4], 'the scorecard is readable');

  const target = read.scorecard.targets[0].id;
  const wrote = (await respond({ method: 'POST', db, env: ENV,
    body: { action: 'reading', id: 'lead_1', target_id: target, period: 2, value: 6 } })).body;
  eq([wrote.status, wrote.recorded, wrote.scorecard.targets[0].months[1]], ['ok', true, 6],
     'a reading can be recorded and comes back in the scorecard');

  const handed = (await respond({ method: 'POST', body: { action: 'handoff', id: 'lead_1', date: day(40) }, db, env: ENV })).body;
  eq(handed.scorecard.handoff, day(40), 'the hand-off date can be set without touching the proposal');
  const bad = await respond({ method: 'POST', body: { action: 'handoff', id: 'lead_1', date: 'December' }, db, env: ENV });
  eq(bad.status, 400, 'a malformed date is refused');

  const dueNow = (await respond({ method: 'POST', body: { action: 'readings-due' }, db, env: ENV })).body;
  ok(dueNow.due.length > 0, 'what is due is listable');
  const early = await respond({ method: 'POST', body: { action: 'score-review', id: 'lead_1' }, db, env: ENV });
  eq(early.status, 400, 'scoring early is refused through the API too');

  const detail = (await respond({ method: 'GET', search: '?id=lead_1', db, env: ENV })).body.lead;
  eq(detail.scorecard.targets.length, 4, 'and the drawer carries it');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
