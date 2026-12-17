// Time from mail and meetings: suggestions, keeping, time added by hand, and the tracker's collection.
//   node hq/test/time.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { normPattern, matchProject, mailMinutes, mailQuery, captureMail, captureMeetings, captureTime,
         addContact, contacts, reviewEntry, timeBoard, collectable, markCollected, localDay, autoKeep, addEntry, proposeContacts, fillContacts, removeContact } from '../lib/time.js';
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
const msg = (id, threadId, to, subject, date, cc = '') => ({ id, threadId, payload: { headers: [
  { name: 'From', value: 'Ryan <hello@kernel-collective.com>' }, { name: 'To', value: to }, { name: 'Cc', value: cc },
  { name: 'Subject', value: subject }, { name: 'Date', value: date }] } });
function fakeReader(messages) {
  const calls = [];
  return { calls,
    async search(q) { calls.push(q); return { messages: messages.map((m) => ({ id: m.id })) }; },
    async message(id) { return messages.find((m) => m.id === id); } };
}
const SELF = ['hello@kernel-collective.com'];
const TZ = 'America/Chicago';

section('Patterns and matching');
{
  eq([normPattern(' Ana@Client.com '), normPattern('@client.com'), normPattern('client.com'), normPattern('nope'), normPattern('')],
     ['ana@client.com', '@client.com', '@client.com', null, null], 'addresses and domains are normalised; junk is refused');
  const list = [{ pattern: 'ana@client.com', project_id: 'p-a' }, { pattern: '@client.com', project_id: 'p-b' }, { pattern: '@other.org', project_id: 'p-c' }];
  eq(matchProject(['ana@client.com', 'bo@client.com'], list).projectId, 'p-a', 'an exact address beats a domain');
  eq(matchProject(['bo@client.com'], list).projectId, 'p-b', 'a domain matches anyone there');
  const tie = matchProject(['bo@client.com', 'x@other.org'], list);
  eq([tie.projectId, tie.matched], [null, true], 'two projects at the same strength are left for a person to file');
  eq(matchProject(['who@else.net'], list).matched, false, 'nobody from a project is no match');
  eq([mailMinutes(1), mailMinutes(3), mailMinutes(20)], [10, 20, 45], 'mail minutes grow per message and are capped');
  eq(mailQuery([], 3), null, 'no contacts means no Gmail query at all');
  ok(/^in:sent newer_than:3d \{to:ana@client.com cc:ana@client.com to:client.com cc:client.com\}$/.test(mailQuery(list.slice(0, 2), 3)),
     'Gmail is only asked for sent mail to project people');
}

section('Mail · drafts grouped per thread per day');
{
  const { db } = fresh();
  await addContact(db, { pattern: '@client.com', projectId: 'p-b' });
  const reader = fakeReader([
    msg('m1', 't1', 'Bo <bo@client.com>', 'Proposal', 'Tue, 15 Dec 2026 15:00:00 +0000'),
    msg('m2', 't1', 'bo@client.com', 'Re: Proposal', 'Tue, 15 Dec 2026 18:00:00 +0000', 'hello@kernel-collective.com'),
    msg('m3', 't2', 'friend@else.net', 'Lunch', 'Tue, 15 Dec 2026 16:00:00 +0000'),
  ]);
  const out = await captureMail(db, { reader, list: await contacts(db), days: 3, self: SELF, tz: TZ });
  eq([out.messages, out.drafts], [3, 1], 'mail to someone off every project makes no entry');
  const [e] = (await timeBoard(db)).drafts;
  eq([e.project_id, e.minutes, e.estimate, e.day, e.who, e.title], ['p-b', 15, 1, '2026-12-15', 'bo@client.com', 'Email: Proposal (2 sent)'],
     'two messages on one thread that day make one 15-minute estimate');
  await captureMail(db, { reader, list: await contacts(db), days: 3, self: SELF, tz: TZ });
  eq((await timeBoard(db)).drafts.length, 1, 'checking again does not duplicate it');
}

section('Meetings · real time, only when over, not declined, with project people');
{
  const { db } = fresh();
  await addContact(db, { pattern: 'ana@client.com', projectId: 'p-a' });
  const nowMs = Date.parse('2026-12-16T20:00:00Z');
  const ev = (id, start, end, attendees, extra = {}) => ({ id, summary: id, start: { dateTime: start }, end: { dateTime: end }, attendees, ...extra });
  const me = (r = 'accepted') => ({ email: 'hello@kernel-collective.com', self: true, responseStatus: r });
  const calendar = { async events() { return [
    ev('kickoff', '2026-12-15T15:00:00Z', '2026-12-15T15:45:00Z', [me(), { email: 'ana@client.com' }]),
    ev('declined', '2026-12-15T17:00:00Z', '2026-12-15T18:00:00Z', [me('declined'), { email: 'ana@client.com' }]),
    ev('later', '2026-12-16T21:00:00Z', '2026-12-16T22:00:00Z', [me(), { email: 'ana@client.com' }]),
    ev('dentist', '2026-12-15T19:00:00Z', '2026-12-15T20:00:00Z', [me(), { email: 'desk@dentist.com' }]),
    { id: 'allday', start: { date: '2026-12-15' }, end: { date: '2026-12-16' }, attendees: [{ email: 'ana@client.com' }] },
  ]; } };
  const out = await captureMeetings(db, { calendar, calendars: ['primary'], list: await contacts(db), days: 3, self: SELF, tz: TZ, nowMs });
  eq(out.drafts, 1, 'one meeting qualifies');
  const [e] = (await timeBoard(db)).drafts;
  eq([e.title, e.minutes, e.estimate, e.project_id], ['Meeting: kickoff', 45, 0, 'p-a'], 'its length is real time, filed by attendee');
}

section('Review · keep, adjust, dismiss, remember');
{
  const { db } = fresh();
  const reader = fakeReader([msg('m1', 't1', 'new@studio.io', 'Hello', 'Mon, 14 Dec 2026 15:00:00 +0000')]);
  await addContact(db, { pattern: '@studio.io', projectId: 'p-x' });
  await addContact(db, { pattern: '@studio.io', projectId: 'p-y' });
  eq((await contacts(db)).map((c) => c.project_id), ['p-y'], 'adding a pattern again moves it');
  await captureMail(db, { reader, list: await contacts(db), days: 3, self: SELF, tz: TZ });
  const [d] = (await timeBoard(db)).drafts;
  await throws(() => reviewEntry(db, { id: d.id, status: 'kept', projectId: '' }), /Pick a project/, 'keeping needs a project');
  const kept = await reviewEntry(db, { id: d.id, status: 'kept', projectId: 'p-z', minutes: 25, remember: true, by: 'kate@k.com' });
  eq([kept.status, kept.project_id, kept.minutes, kept.estimate, kept.reviewed_by], ['kept', 'p-z', 25, 0, 'kate@k.com'],
     'a kept entry records the project, the corrected minutes and who kept it');
  eq((await contacts(db)).find((c) => c.pattern === 'new@studio.io')?.project_id, 'p-z', 'remember files that address under the project');
  await captureMail(db, { reader, list: await contacts(db), days: 3, self: SELF, tz: TZ });
  eq((await db.get('SELECT minutes, project_id FROM time_entries WHERE id = ?', [d.id])), { minutes: 25, project_id: 'p-z' },
     'capture never rewrites a reviewed entry');
}

section('Tracker · collect kept entries exactly once');
{
  const { sqlite, db } = fresh();
  await addContact(db, { pattern: '@client.com', projectId: 'p-b' });
  await captureMail(db, { reader: fakeReader([
    msg('a', 't1', 'bo@client.com', 'One', 'Mon, 14 Dec 2026 15:00:00 +0000'),
    msg('b', 't2', 'bo@client.com', 'Two', 'Mon, 14 Dec 2026 16:00:00 +0000')]), list: await contacts(db), days: 3, self: SELF, tz: TZ });
  const [d1, d2] = (await timeBoard(db)).drafts;
  await reviewEntry(db, { id: d1.id, status: 'kept' });
  await reviewEntry(db, { id: d2.id, status: 'dismissed' });
  const env = { DB: fakeD1(sqlite), HQ_SYNC_TOKEN: 't'.repeat(44) };
  const post = (body, token = env.HQ_SYNC_TOKEN) => onRequestPost({ env, request: new Request('https://kernel-collective.com/api/hq/sync', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }) });
  eq((await post({ time: 'collect' }, 'wrong')).status, 401, 'collecting needs the token');
  const got = await (await post({ time: 'collect' })).json();
  eq(got.entries.map((e) => [e.id, e.projectId, e.kind, e.minutes, e.estimate]), [[d1.id, 'p-b', 'touch', 10, true]],
     'only kept, uncollected entries are offered, as tracker touches');
  eq((await (await post({ time: 'collected', ids: [d1.id, d2.id] })).json()).collected, 1, 'marking stores only the kept one');
  eq((await collectable(db)).length, 0, 'and it is not offered again');
  await throws(() => reviewEntry(db, { id: d1.id, status: 'draft' }), /already has/, 'a collected entry is changed in the tracker, not here');
  eq(await markCollected(db, []), 0, 'an empty list is fine');
}

section('Suggestions count on their own after a day');
{
  const { db, sqlite } = fresh();
  const ins = (id, pid, at, created) => sqlite.prepare(
    `INSERT INTO time_entries (id, source, source_ref, project_id, title, day, at, minutes, created_at)
     VALUES (?, 'mail', ?, ?, 'Email: x', '2026-12-10', ?, 10, ?)`).run(id, 'mail:' + id, pid, at, created);
  const nowMs = Date.parse('2026-12-17T12:00:00Z');
  ins('old', 'p-a', '2026-12-15T10:00:00Z', '2026-12-15T10:05:00Z');
  ins('fresh', 'p-a', '2026-12-17T09:00:00Z', '2026-12-17T09:05:00Z');
  ins('recentmail', 'p-a', '2026-12-17T08:00:00Z', '2026-12-15T10:05:00Z');
  ins('unfiled', null, '2026-12-14T10:00:00Z', '2026-12-14T10:05:00Z');
  eq(await autoKeep(db, { nowMs }), 1, 'only a filed suggestion untouched for a day is kept');
  const st = Object.fromEntries(sqlite.prepare('SELECT id, status, reviewed_by FROM time_entries').all().map((r) => [r.id, r.status + ':' + r.reviewed_by]));
  eq(st, { old: 'kept:auto', fresh: 'draft:null', recentmail: 'draft:null', unfiled: 'draft:null' },
     'new ones, ones with mail in the last day, and unfiled ones wait');
  await reviewEntry(db, { id: 'fresh', status: 'dismissed' });
  eq(await autoKeep(db, { nowMs: nowMs + 3 * 864e5 }), 1, 'a dismissed one is never kept later');
}

section('Time added by hand');
{
  const { db } = fresh();
  const nowMs = Date.parse('2026-12-17T03:00:00Z'); // 9 PM on the 16th in Chicago
  const e = await addEntry(db, { projectId: 'p-a', minutes: 45, title: 'Call from the car', by: 'ryan@k.com', tz: TZ, nowMs });
  eq([e.source, e.status, e.day, e.estimate, e.minutes, e.reviewed_by], ['manual', 'kept', '2026-12-16', 0, 45, 'ryan@k.com'],
     'it counts at once, on today in Chicago, as real time');
  const back = await addEntry(db, { projectId: 'p-a', minutes: 30, title: 'Site visit', day: '2026-12-12', tz: TZ, nowMs });
  eq(back.day, '2026-12-12', 'an earlier day can be chosen');
  await throws(() => addEntry(db, { projectId: '', minutes: 30, title: 'x', nowMs }), /Pick a project/, 'it needs a project');
  await throws(() => addEntry(db, { projectId: 'p-a', minutes: 0, title: 'x', nowMs }), /Minutes/, 'and some minutes');
  await throws(() => addEntry(db, { projectId: 'p-a', minutes: 30, title: ' ', nowMs }), /short note/, 'and a note');
  await throws(() => addEntry(db, { projectId: 'p-a', minutes: 30, title: 'x', day: '2026-12-20', tz: TZ, nowMs }), /today or earlier/, 'not a future day');
  const got = (await collectable(db)).map((r) => [r.source, r.estimate]);
  eq(got, [['manual', false], ['manual', false]], 'the tracker collects them like any kept entry');
  const env = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: 'ryan@kernel-collective.example' };
  const r = await respond({ method: 'POST', body: { action: 'time-add', projectId: 'p-b', minutes: 20, title: 'Notes' }, db, env });
  eq([r.status, r.body.entry.reviewed_by, r.body.kept.length], [200, 'ryan@kernel-collective.example', 3], 'and they can be added from the board');
}

section('Client contacts fill themselves in');
{
  const projects = [
    { id: 'p-feral', client: 'Lunisa Arts / Feral + Lunisa', name: 'Feral', detail: { links: [{ url: 'https://lunisaarts.com' }] } },
    { id: 'p-mi', client: 'Mi Casita (Milena and Bianca)', name: 'Mi Casita', detail: { links: [{ url: 'https://micasita.kernel-collective.com' }, { url: 'https://www.micasitachildcarecenter.com/about' }] } },
    { id: 'p-yes', client: 'YES Wealth Management', name: 'YES Wealth', detail: { contact: 'Bob (bob@yeswealth.com); Maddie' } },
    { id: 'p-port', client: 'Port 2050 Coffee Roasters', name: 'Port 2050', detail: { links: [{ url: 'https://claude.ai/artifact/x' }] } },
    { id: 'p-site', client: 'Kernel Collective', name: 'Site', detail: { links: [{ url: 'https://kernel-collective.com' }] } },
    { id: 'p-a', client: 'Shared Co', detail: { links: [{ url: 'https://shared.com' }] } },
    { id: 'p-b', client: 'Shared Co two', detail: { links: [{ url: 'https://shared.com' }] } },
  ];
  const leads = [
    { business: 'Port 2050 Coffee Roasters', email: 'owner@gmail.com', website: '' },
    { business: 'Something else', email: 'm@micasitachildcarecenter.com', website: 'micasitachildcarecenter.com' },
    { business: 'Unrelated Bakery', email: 'x@bakery.com', website: 'bakery.com' },
  ];
  const got = Object.fromEntries(proposeContacts(projects, leads).map((c) => [c.pattern, c.projectId]));
  eq(got, { '@lunisaarts.com': 'p-feral', '@micasitachildcarecenter.com': 'p-mi', 'm@micasitachildcarecenter.com': 'p-mi',
            'bob@yeswealth.com': 'p-yes', 'owner@gmail.com': 'p-port' },
     'client sites, contact lines and matching leads; never Kernel, tools, free-mail domains, or a domain two projects share');

  const { db, sqlite } = fresh();
  sqlite.prepare(`INSERT INTO tracker_projects (id, name, client, synced_at, detail) VALUES ('p-feral','Feral','Lunisa Arts','x',?)`)
    .run(JSON.stringify({ links: [{ url: 'https://lunisaarts.com' }] }));
  eq(await fillContacts(db), 1, 'HQ fills in the list');
  eq((await contacts(db)).map((c) => [c.pattern, c.added_by]), [['@lunisaarts.com', 'auto']], 'marked as filled in by HQ');
  await removeContact(db, '@lunisaarts.com');
  await fillContacts(db);
  eq((await contacts(db)).length, 0, 'one a person removed stays removed');
  await addContact(db, { pattern: '@lunisaarts.com', projectId: 'p-feral', by: 'ryan@k.com' });
  eq((await contacts(db)).length, 1, 'and adding it by hand brings it back');
}

section('Board actions and a pass with nothing connected');
{
  const { db } = fresh();
  const env = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: 'ryan@kernel-collective.example' };
  const call = (body) => respond({ method: 'POST', body, db, env });
  const added = await call({ action: 'time-contact-add', pattern: 'ana@client.com', projectId: 'p-a' });
  eq([added.status, added.body.contacts.length], [200, 1], 'a contact can be added from the board');
  eq((await call({ action: 'time-contact-add', pattern: 'nope', projectId: 'p-a' })).status, 400, 'a bad pattern is refused');
  eq((await call({ action: 'time-contact-remove', pattern: 'ana@client.com' })).body.contacts.length, 0, 'and removed');
  eq((await respond({ method: 'POST', body: { action: 'time' }, db, env: {} })).status, 401, 'nobody else can see it');
  eq((await captureTime(db, {})).ran, false, 'with no mailbox a pass does nothing');
  eq(localDay('2026-12-16T03:00:00Z', TZ), '2026-12-15', 'days are counted in Chicago time');
}

function fakeD1(sqlite) {
  const stmt = (sql, p = []) => ({
    bind: (...q) => stmt(sql, q),
    all: async () => ({ results: sqlite.prepare(sql).all(...p) }),
    first: async () => sqlite.prepare(sql).get(...p) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...p).changes) } }),
    _sql: sql, _p: p,
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => list.map((s) => sqlite.prepare(s._sql).run(...s._p)) };
}

console.log(`\n${pass} checks passed${fail ? `, ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
