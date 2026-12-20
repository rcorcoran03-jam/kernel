// Morning brief and follow-ups-due alerts.
//   node hq/test/reminders.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { create, update } from '../lib/leads.js';
import { generateVapidKeys } from '../lib/webpush.js';
import { receiveMorningBrief, morningBrief, followUpsDue, followUpMessage, alertFollowUps } from '../lib/reminders.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
function fresh() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  return nodeAdapter(sqlite);
}
const keys = await generateVapidKeys();
const env = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: 'ryan@kernel-collective.example',
  VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
// A device row whose push endpoint just counts calls.
async function withDevice(db) {
  await db.run(`INSERT INTO push_subscriptions (endpoint, p256dh, auth, label) VALUES (?,?,?,?)`,
    ['https://web.push.apple.com/test', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg', 'iPhone']);
  const calls = [];
  return { calls, fetcher: async (url) => { calls.push(url); return new Response('', { status: 201 }); } };
}

section('Morning brief · kept, alerted once, readable from HQ');
{
  const db = fresh();
  const { calls, fetcher } = await withDevice(db);
  const text = '• Gone cold: Parkway (21 days)\n• Ready to show: Mi Casita\nNext steps…';
  const r = await receiveMorningBrief(db, env, { day: '2026-12-21', text }, { fetcher });
  eq([r.stored, r.sent, calls.length], [true, 1, 1], 'the first brief of the day alerts');
  const again = await receiveMorningBrief(db, env, { day: '2026-12-21', text }, { fetcher });
  eq([again.stored, calls.length], [false, 1], 'a retried push does not alert twice');
  const b = await morningBrief(db, '2026-12-21');
  eq([b.text, b.headline], [text, 'Gone cold: Parkway (21 days)\nReady to show: Mi Casita'], 'the text is kept, the headline is its first two lines');
  const latest = await respond({ method: 'POST', body: { action: 'morning-brief' }, db, env });
  eq(latest.body.brief.day, '2026-12-21', 'HQ opens the latest brief with no day given');
  let threw = false; try { await receiveMorningBrief(db, env, { text: ' ' }); } catch { threw = true; }
  ok(threw, 'an empty brief is refused');
}

section('Follow-ups due · leads and tracker projects, once a day after 7 AM');
{
  const db = fresh();
  const { calls, fetcher } = await withDevice(db);
  const a = await create(db, { name: 'Ana', business: 'Mi Casita' }, 't');
  await update(db, a.id, { nextStep: { text: 'Send proposal', due: '2026-12-20' } }, 't');
  const b = await create(db, { name: 'Bo', business: 'Later Co' }, 't');
  await update(db, b.id, { nextStep: { text: 'Check in', due: '2026-12-30' } }, 't');
  const c = await create(db, { name: 'Cy', business: 'Paused Co' }, 't');
  await update(db, c.id, { nextStep: { text: 'x', due: '2026-12-01' }, stage: 'paused' }, 't');
  await db.run(`INSERT INTO tracker_projects (id, name, stage, next_step, detail, synced_at) VALUES (?,?,?,?,?,?)`,
    ['p-park', 'Parkway', 'pipeline', 'Nudge', JSON.stringify({ nextTouch: '2026-12-18' }), '2026-12-20T00:00:00Z']);
  await db.run(`INSERT INTO tracker_projects (id, name, stage, detail, synced_at) VALUES (?,?,?,?,?)`,
    ['p-done', 'Old', 'closed', JSON.stringify({ nextTouch: '2026-12-01' }), '2026-12-20T00:00:00Z']);

  const due = await followUpsDue(db, '2026-12-21');
  eq([due.leads.map((l) => l.name), due.projects.map((p) => p.name)], [['Mi Casita'], ['Parkway']], 'overdue and due today, not later, paused or closed');
  const msg = followUpMessage(due, '2026-12-21');
  eq([msg.title, msg.body], ['2 follow-ups due', 'Mi Casita · Send proposal (12/20)\nParkway · Nudge (12/18)'], 'one digest, who and what');

  const early = Date.parse('2026-12-21T12:00:00Z'); // 6 AM in Chicago
  eq((await alertFollowUps(db, env, { nowMs: early, fetcher })).skipped, 'too early', 'nothing before 7 AM local');
  const morning = Date.parse('2026-12-21T14:17:00Z'); // 8:17 AM
  const r = await alertFollowUps(db, env, { nowMs: morning, fetcher });
  eq([r.sent, r.due, calls.length], [1, 2, 1], 'the first ping after 7 sends it');
  const r2 = await alertFollowUps(db, env, { nowMs: morning + 2 * 3600e3, fetcher });
  eq([r2.skipped, calls.length], ['already alerted today', 1], 'and only once that day');
  const next = await alertFollowUps(db, env, { nowMs: morning + 24 * 3600e3, fetcher });
  eq(next.sent, 1, 'still overdue tomorrow, so it says so again');

  const quiet = fresh();
  eq((await alertFollowUps(quiet, env, { nowMs: morning })).skipped, 'nothing due', 'nothing due: nothing sent');
  eq((await alertFollowUps(quiet, {}, { nowMs: morning })).configured, false, 'no keys: a quiet no-op');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
