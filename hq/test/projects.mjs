// The tracker's project list: the push through /api/hq/sync, and the board's read.
//   node hq/test/projects.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { ingestProjects, trackerProjects, MAX_PROJECTS, MAX_TASKS } from '../lib/projects.js';
import { onRequestPost } from '../../functions/api/hq/sync.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);
const throws = async (fn, re, label) => { try { await fn(); ok(false, label); } catch (e) { ok(re.test(e.message), `${label}  (${e.message})`); } };

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
function fresh() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  return { sqlite, db: nodeAdapter(sqlite) };
}
// Enough of D1's binding API for the Pages Function to run against node:sqlite.
function fakeD1(sqlite) {
  const stmt = (sql, p = []) => ({
    bind: (...q) => stmt(sql, q),
    all: async () => ({ results: sqlite.prepare(sql).all(...p) }),
    first: async () => sqlite.prepare(sql).get(...p) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...p).changes) } }),
    _sql: sql, _p: p,
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (list) => {
      sqlite.exec('BEGIN');
      try { const out = list.map((s) => sqlite.prepare(s._sql).run(...s._p)); sqlite.exec('COMMIT'); return out; }
      catch (e) { sqlite.exec('ROLLBACK'); throw e; }
    },
  };
}

const SAMPLE = [
  { id: 'p-parkway', name: 'Exam Room · Parkway Clinic', client: 'Parkway', arm: 'lab', stage: 'pipeline', built: 'prototype',
    heat: 3, status: 'Pitching. Demo readiness is the thing to watch.', next: 'Map where PHI is used',
    steps: { open: 3, doing: 1, blocked: 0, done: 0 }, url: 'https://claude.ai/artifact/x#p-p-parkway' },
  { id: 'p-site', name: 'Kernel site', arm: 'house', stage: 'building', built: 'live', heat: 4,
    status: 'Live.', steps: { open: 5, doing: 1, done: 1 } },
  { id: 'p-port', name: 'Port 2050', arm: 'lab', stage: 'pipeline', built: 'idea', heat: 1 },
];

section('Ingest · the tracker list is stored as given, hottest first');
{
  const { db } = fresh();
  const out = await ingestProjects(db, SAMPLE, '2026-12-10T09:00:00.000Z');
  eq(out, { projects: 3, syncedAt: '2026-12-10T09:00:00.000Z' }, 'a push reports how many it stored');
  const read = await trackerProjects(db);
  eq(read.projects.map((p) => p.id), ['p-site', 'p-parkway', 'p-port'], 'read back hottest first');
  eq(read.syncedAt, '2026-12-10T09:00:00.000Z', 'with the time of the push');
  const pk = read.projects.find((p) => p.id === 'p-parkway');
  eq([pk.stage, pk.built, pk.heat, pk.next_step, pk.steps_open, pk.steps_doing], ['pipeline', 'prototype', 3, 'Map where PHI is used', 3, 1],
     'stage, build, heat, next step and step counts survive');
}

section('Ingest · a push replaces the list');
{
  const { db } = fresh();
  await ingestProjects(db, SAMPLE);
  await ingestProjects(db, SAMPLE.slice(0, 1));
  eq((await trackerProjects(db)).projects.map((p) => p.id), ['p-parkway'], 'a project removed in the tracker is gone after the next push');
  await ingestProjects(db, SAMPLE.slice(0, 1));
  eq((await trackerProjects(db)).projects.length, 1, 'the same push twice writes the same rows');
  await ingestProjects(db, []);
  eq((await trackerProjects(db)), { projects: [], syncedAt: null }, 'an empty list empties it');
}

section('Ingest · bad input changes nothing');
{
  const { db } = fresh();
  await ingestProjects(db, SAMPLE);
  await throws(() => ingestProjects(db, 'nope'), /list/, 'a non-list is refused');
  await throws(() => ingestProjects(db, [{ id: 'a' }]), /id and a name/, 'a project with no name is refused');
  await throws(() => ingestProjects(db, [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }]), /twice/, 'a repeated id is refused');
  await throws(() => ingestProjects(db, Array.from({ length: MAX_PROJECTS + 1 }, (_, i) => ({ id: 'p' + i, name: 'P' }))), /At most/, 'too many projects is refused');
  eq((await trackerProjects(db)).projects.length, 3, 'and after all of that the earlier list is intact');
}

section('Ingest · values are cleaned, not trusted');
{
  const { db } = fresh();
  await ingestProjects(db, [{ id: 'x', name: '  Spaced\n  name ', arm: 'evil', stage: 'nope', built: 'rocket', heat: 9,
    url: 'javascript:alert(1)', steps: { open: -4, doing: 'two' } }]);
  const [p] = (await trackerProjects(db)).projects;
  eq([p.name, p.arm, p.stage, p.built, p.heat, p.url, p.steps_open, p.steps_doing], ['Spaced name', null, null, null, 5, null, 0, 0],
     'unknown values become null, heat is clamped, only https links are kept, counts are never negative');
}

section('Board · the projects action');
{
  const { db } = fresh();
  await ingestProjects(db, SAMPLE);
  const out = await respond({ method: 'POST', body: { action: 'projects' }, db,
    env: { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: 'ryan@kernel-collective.example' } });
  eq([out.status, out.body.status, out.body.projects.length], [200, 'ok', 3], 'the board can read the list');
  const shut = await respond({ method: 'POST', body: { action: 'projects' }, db, env: {} });
  eq(shut.status, 401, 'and nobody else can');
}

section('Endpoint · POST /api/hq/sync with a projects body');
{
  const { sqlite } = fresh();
  const env = { DB: fakeD1(sqlite), HQ_SYNC_TOKEN: 't'.repeat(44) };
  const post = (body, token) => onRequestPost({ env, request: new Request('https://kernel-collective.com/api/hq/sync', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body) }) });
  const denied = await post({ projects: SAMPLE }, 'wrong');
  eq(denied.status, 401, 'a wrong token is refused');
  eq(sqlite.prepare('SELECT COUNT(*) n FROM tracker_projects').get().n, 0, 'and stores nothing');
  const good = await post({ projects: SAMPLE }, env.HQ_SYNC_TOKEN);
  const body = await good.json();
  eq([good.status, body.status, body.projects.projects], [200, 'ok', 3], 'the right token stores the list');
  ok(!('sync' in body), 'a projects push does not also run the mailbox sync');
  const bad = await post({ projects: [{ id: 'a' }] }, env.HQ_SYNC_TOKEN);
  eq(bad.status, 400, 'a bad list answers 400');
  eq(sqlite.prepare('SELECT COUNT(*) n FROM tracker_projects').get().n, 3, 'and leaves the stored list alone');
}

section('Record · the full project travels with the push, cleaned');
{
  const { db } = fresh();
  await ingestProjects(db, [{ ...SAMPLE[0], summary: 'Exam room scheduling for a small clinic.', contact: 'Dr Resch', lastTouch: '2026-12-01',
    nextTouch: 'soon', value: 4800, odds: 140, minutes: 600,
    links: [{ label: 'Demo', url: 'https://example.com/demo' }, { label: 'Bad', url: 'javascript:x' }],
    tasks: [{ title: 'Map where PHI is used', status: 'doing', due: '2026-12-20', notes: 'Ask about the EHR' },
      { title: 'Send a demo link', status: 'weird', blocked: 1 }, { status: 'done' }],
    activity: [{ title: 'PR 3: intake form', kind: 'pr', at: 1797000000000, minutes: 90, estimate: true, url: 'https://github.com/x/y/pull/3' },
      { title: 'No time', kind: 'ship' }] }, SAMPLE[1]]);
  const read = await trackerProjects(db);
  const d = read.projects.find((p) => p.id === 'p-parkway').detail;
  eq([d.summary, d.contact, d.lastTouch, d.nextTouch, d.value, d.odds, d.minutes], ['Exam room scheduling for a small clinic.', 'Dr Resch', '2026-12-01', undefined, 4800, undefined, 600],
     'summary, contact and dates are kept; a bad date or odds over 100 are dropped');
  eq(d.links, [{ label: 'Demo', url: 'https://example.com/demo' }], 'only https links are kept');
  eq(d.tasks.map((t) => [t.title, t.status, !!t.blocked]), [['Map where PHI is used', 'doing', false], ['Send a demo link', 'backlog', true]],
     'steps keep their status (unknown becomes backlog) and an untitled step is dropped');
  eq(d.activity.map((a) => a.title), ['PR 3: intake form'], 'work with no time is dropped');
  eq(read.projects.find((p) => p.id === 'p-site').detail, null, 'a project pushed without a record has none');
  await ingestProjects(db, [{ id: 'big', name: 'Big', tasks: Array.from({ length: MAX_TASKS + 10 }, (_, i) => ({ title: 'Step ' + i })) }]);
  eq((await trackerProjects(db)).projects[0].detail.tasks.length, MAX_TASKS, 'steps are capped');
}

section('Record · a database without migration 0013 still takes the push');
{
  const sqlite = new DatabaseSync(':memory:');
  for (const f of readdirSync(MIG).sort().filter((f) => f < '0013')) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  const db = nodeAdapter(sqlite);
  const out = await ingestProjects(db, [{ ...SAMPLE[0], summary: 'Kept for later', tasks: [{ title: 'A step' }] }]);
  eq(out.projects, 1, 'the summary rows are stored');
  eq((await trackerProjects(db)).projects[0].detail, null, 'with no record until the column exists');
}

console.log(`\n${pass} checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
