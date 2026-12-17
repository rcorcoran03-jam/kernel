// Time from mail and meetings, plus time added by hand.
//
// The idea is borrowed from legal timekeeping tools: capture the work from
// where it already leaves a trace, so nobody has to type it in. Three rules
// hold it to what a two-person studio needs:
//  1. Narrow by construction. Gmail is only ever asked for sent mail to the
//     addresses and domains on a project, and a meeting with nobody from a
//     project is dropped in memory. Nothing else is read or stored.
//  2. Quiet by default. A suggestion filed under a project is kept on its own
//     after a day (KEEP_AFTER_HOURS) unless someone changes or dismisses it.
//     One that no contact rule could file waits for a person.
//  3. Honest about guesses. Mail time is an estimate and says so; a meeting's
//     length is real time.

import { gmailReader, normalize, MailNotConnected } from './mail-transport.js';
import { mailbox, accessTokenFor } from './mail-sync.js';
import { newId, now } from './events.js';

export const MAIL_DAYS = 3;          // each pass looks back this far
export const FIRST_DAYS = 14;        // and this far the first time
export const MAX_MESSAGES = 100;     // sent messages read per pass
export const KEEP_AFTER_HOURS = 24;  // untouched suggestions with a project are kept after this
const CAL = 'https://www.googleapis.com/calendar/v3/calendars';

// ---------- who is on which project ----------

// An address, or a whole domain written as @domain or domain.com.
export function normPattern(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/^mailto:/, '');
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return s;
  const d = s.replace(/^@/, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return '@' + d;
  return null;
}

export const contacts = (db) => db.all('SELECT * FROM project_contacts WHERE muted = 0 ORDER BY project_id, pattern');

export async function addContact(db, { pattern, projectId, by }) {
  const p = normPattern(pattern);
  if (!p) throw new Error('Give an email address or a domain, like name@client.com or @client.com.');
  if (!projectId) throw new Error('Which project?');
  await db.run(
    `INSERT INTO project_contacts (pattern, project_id, added_by) VALUES (?,?,?)
     ON CONFLICT(pattern) DO UPDATE SET project_id = excluded.project_id, added_by = excluded.added_by, muted = 0`,
    [p, projectId, by || null]);
  return p;
}

// Removing is remembered, so filling in the list later doesn't bring it back.
export async function removeContact(db, pattern) {
  await db.run('UPDATE project_contacts SET muted = 1 WHERE pattern = ?', [normPattern(pattern) || String(pattern)]);
}

// ---------- filling the list in ----------

// Hosts that are never a client: Kernel's own, the tools links point at, and
// free mail (a gmail.com domain rule would file half the world).
const NOT_CLIENT = /(^|\.)(kernel-collective\.com|claude\.ai|anthropic\.com|github\.com|google\.com|pages\.dev|notion\.so|figma\.com|canva\.com|squarespace\.com|wix\.com|wixsite\.com|square\.site|instagram\.com|facebook\.com|linkedin\.com)$/;
export const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com',
  'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'comcast.net', 'proton.me', 'protonmail.com', 'att.net', 'q.com', 'usfamily.net']);

export function hostOf(url) {
  try { return new URL(/^https?:/i.test(url) ? url : 'https://' + url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}
const words = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
// "Lunisa Arts / Feral + Lunisa" → ["lunisa arts", "feral", "lunisa"]; short scraps are dropped.
const clientNames = (p) => [p.client, p.name].flatMap((s) => String(s || '').split(/[\/+(),]| and /))
  .map(words).filter((w) => w.length >= 5);

// What HQ would put on the list for each project, from what it already holds:
//  - the client's own site among the project's links → @domain
//  - an email written in the project's contact line
//  - a lead whose website is that site, or whose business is the client → the
//    lead's address, plus @domain when it is the client's own (not free mail)
// A pattern two projects would both claim is left out for a person to file.
export function proposeContacts(projects, leads) {
  const want = new Map(); // pattern -> Set(projectId)
  const add = (pat, pid) => { const p = normPattern(pat); if (p) (want.get(p) || want.set(p, new Set()).get(p)).add(pid); };
  for (const p of projects) {
    if (p.stage === 'closed' || /kernel/i.test(p.client || '')) continue;
    const d = p.detail || {};
    const sites = new Set((d.links || []).map((l) => hostOf(l.url)).filter((h) => h && !NOT_CLIENT.test(h)));
    sites.forEach((h) => add('@' + h, p.id));
    for (const m of String(d.contact || '').matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) add(m[0], p.id);
    const names = clientNames(p);
    for (const l of leads) {
      const site = hostOf(l.website || '');
      const biz = words(l.business);
      const hit = (site && sites.has(site)) || (biz.length >= 5 && names.some((n) => biz === n || biz.includes(n) || n.includes(biz)));
      if (!hit || !l.email) continue;
      add(l.email, p.id);
      const dom = String(l.email).split('@')[1]?.toLowerCase();
      if (dom && !FREE_MAIL.has(dom) && !NOT_CLIENT.test(dom)) add('@' + dom, p.id);
    }
  }
  const out = [];
  for (const [pattern, ids] of want) if (ids.size === 1) out.push({ pattern, projectId: [...ids][0] });
  return out;
}

// Adds what's proposed and not already there. Never touches a pattern a
// person added, moved or removed.
export async function fillContacts(db) {
  const [rows, leads, have] = await Promise.all([
    db.all('SELECT * FROM tracker_projects').catch(() => []),
    db.all("SELECT business, email, website FROM leads WHERE email IS NOT NULL AND email != ''").catch(() => []),
    db.all('SELECT pattern FROM project_contacts'),
  ]);
  const projects = rows.map((r) => { let d = null; try { d = r.detail ? JSON.parse(r.detail) : null; } catch {} return { ...r, detail: d }; });
  const known = new Set(have.map((r) => r.pattern));
  let added = 0;
  for (const c of proposeContacts(projects, leads)) {
    if (known.has(c.pattern)) continue;
    await db.run("INSERT OR IGNORE INTO project_contacts (pattern, project_id, added_by) VALUES (?,?, 'auto')", [c.pattern, c.projectId]);
    added++;
  }
  return added;
}

// An exact address beats a domain. Two projects tied on the same strength is
// a guess, and a guess is left for a person to file.
export function matchProject(addresses, list) {
  const exact = new Map(), domain = new Map();
  for (const c of list) (c.pattern.startsWith('@') ? domain : exact).set(c.pattern, c.project_id);
  const hits = { exact: new Map(), domain: new Map() };
  for (const raw of addresses) {
    const a = String(raw || '').toLowerCase();
    if (!a.includes('@')) continue;
    if (exact.has(a)) { const p = exact.get(a); hits.exact.set(p, [...(hits.exact.get(p) || []), a]); continue; }
    const d = '@' + a.split('@')[1];
    if (domain.has(d)) { const p = domain.get(d); hits.domain.set(p, [...(hits.domain.get(p) || []), a]); }
  }
  for (const tier of [hits.exact, hits.domain]) {
    if (tier.size === 1) { const [[projectId, who]] = [...tier]; return { projectId, who, matched: true }; }
    if (tier.size > 1) return { projectId: null, who: [...tier.values()].flat(), matched: true };
  }
  return { projectId: null, who: [], matched: false };
}

export function localDay(iso, tz = 'America/Chicago') {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// Writing and answering mail on a project: ten minutes for the first message
// of the day on a thread, five for each one after, never more than 45.
export const mailMinutes = (n) => Math.min(45, 10 + 5 * Math.max(0, n - 1));

// A draft is refreshed as more mail arrives that day; a reviewed entry is never
// touched again by capture.
async function upsertDraft(db, e) {
  await db.run(
    `INSERT INTO time_entries (id, source, source_ref, project_id, title, who, day, at, minutes, estimate)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(source_ref) DO UPDATE SET
       title = excluded.title, who = excluded.who, at = excluded.at, minutes = excluded.minutes,
       project_id = COALESCE(time_entries.project_id, excluded.project_id)
     WHERE time_entries.status = 'draft'`,
    [newId('te'), e.source, e.source_ref, e.project_id, e.title, e.who, e.day, e.at, e.minutes, e.estimate ? 1 : 0]);
}

// ---------- capture ----------

export function mailQuery(list, days) {
  const pats = list.map((c) => (c.pattern.startsWith('@') ? c.pattern.slice(1) : c.pattern));
  if (!pats.length) return null;
  const any = pats.map((p) => `to:${p} cc:${p}`).join(' ');
  return `in:sent newer_than:${days}d {${any}}`;
}

export async function captureMail(db, { reader, list, days, self = [], tz }) {
  const q = mailQuery(list, days);
  if (!q) return { messages: 0, drafts: 0, skipped: 'no project contacts yet' };
  const mine = new Set(self.filter(Boolean).map((a) => a.toLowerCase()));
  const ids = [];
  let pageToken;
  do {
    const page = await reader.search(q, { pageToken });
    for (const m of page.messages ?? []) if (!ids.includes(m.id)) ids.push(m.id);
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < MAX_MESSAGES);

  const groups = new Map();
  for (const id of ids.slice(0, MAX_MESSAGES)) {
    const m = normalize(await reader.message(id));
    const others = [...m.to, ...m.cc].filter((a) => !mine.has(a));
    const hit = matchProject(others, list);
    if (!hit.matched) continue;
    const day = localDay(m.sentAt, tz);
    const key = `mail:${m.threadId}:${day}`;
    const g = groups.get(key) || { n: 0, at: m.sentAt, subject: m.subject, projectId: hit.projectId, who: new Set(), day };
    g.n++;
    if (m.sentAt > g.at) g.at = m.sentAt;
    hit.who.forEach((w) => g.who.add(w));
    groups.set(key, g);
  }
  for (const [key, g] of groups) {
    await upsertDraft(db, {
      source: 'mail', source_ref: key, project_id: g.projectId,
      title: `Email: ${g.subject || '(no subject)'}${g.n > 1 ? ` (${g.n} sent)` : ''}`.slice(0, 200),
      who: [...g.who].join(', '), day: g.day, at: g.at, minutes: mailMinutes(g.n), estimate: true,
    });
  }
  return { messages: ids.length, drafts: groups.size };
}

export class CalendarNotAllowed extends Error {
  constructor(m) { super(m); this.name = 'CalendarNotAllowed'; this.code = 'calendar-not-allowed'; }
}

export function calendarReader({ token, fetcher = fetch } = {}) {
  return {
    async events(calendarId, { timeMin, timeMax }) {
      const out = [];
      let pageToken;
      do {
        const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin, timeMax, maxResults: '250' });
        if (pageToken) q.set('pageToken', pageToken);
        const r = await fetcher(`${CAL}/${encodeURIComponent(calendarId)}/events?${q}`, { headers: { Authorization: `Bearer ${token}` } });
        if (r.status === 401 || r.status === 403) {
          throw new CalendarNotAllowed('HQ can\'t read this calendar yet. Reconnect Google in HQ setup to allow it.');
        }
        if (!r.ok) throw new Error(`Google Calendar answered ${r.status}.`);
        const body = await r.json();
        out.push(...(body.items ?? []));
        pageToken = body.nextPageToken;
      } while (pageToken && out.length < 1000);
      return out;
    },
  };
}

// A meeting counts once it is over, has a time (not all day), wasn't declined,
// and has someone from a project on it.
export async function captureMeetings(db, { calendar, calendars, list, days, self = [], tz, nowMs = Date.now() }) {
  if (!list.length) return { events: 0, drafts: 0, skipped: 'no project contacts yet' };
  const mine = new Set(self.filter(Boolean).map((a) => a.toLowerCase()));
  const timeMin = new Date(nowMs - days * 864e5).toISOString();
  const timeMax = new Date(nowMs).toISOString();
  let seen = 0, drafts = 0;
  for (const cal of calendars) {
    for (const ev of await calendar.events(cal, { timeMin, timeMax })) {
      seen++;
      if (ev.status === 'cancelled' || !ev.start?.dateTime || !ev.end?.dateTime) continue;
      const start = Date.parse(ev.start.dateTime), end = Date.parse(ev.end.dateTime);
      if (!(end > start) || end > nowMs) continue;
      const people = ev.attendees ?? [];
      const me = people.find((p) => p.self || mine.has(String(p.email || '').toLowerCase()));
      if (me && me.responseStatus === 'declined') continue;
      const others = people.filter((p) => p !== me && !p.resource).map((p) => String(p.email || '').toLowerCase());
      const hit = matchProject(others, list);
      if (!hit.matched) continue;
      const at = new Date(start).toISOString().replace(/\.\d{3}Z$/, 'Z');
      await upsertDraft(db, {
        source: 'meeting', source_ref: `meeting:${ev.id}:${at}`, project_id: hit.projectId,
        title: `Meeting: ${ev.summary || 'untitled'}`.slice(0, 200), who: hit.who.join(', '),
        day: localDay(at, tz), at, minutes: Math.min(480, Math.round((end - start) / 60000)), estimate: false,
      });
      drafts++;
    }
  }
  return { events: seen, drafts };
}

async function readState(db) {
  const row = await db.get("SELECT cursor FROM sync_state WHERE source = 'time'");
  try { return row?.cursor ? JSON.parse(row.cursor) : null; } catch { return null; }
}

// One pass over mail and meetings. Each half fails on its own: a calendar that
// isn't allowed yet must not stop mail, and the other way round.
export async function captureTime(db, env = {}, { fetcher = fetch, nowMs = Date.now() } = {}) {
  const box = await mailbox(db);
  if (!box || box.status !== 'connected') return { ran: false, reason: 'No mailbox is connected yet.' };
  const prior = await readState(db);
  const days = prior?.at ? MAIL_DAYS : FIRST_DAYS;
  await fillContacts(db).catch((e) => console.error('hq contacts:', e.message));
  const list = await contacts(db);
  const self = [box.address, env.HQ_ACCOUNT, env.HQ_SEND_AS];
  const tz = env.HQ_TZ || 'America/Chicago';
  const calendars = String(env.HQ_CALENDARS || 'primary').split(',').map((c) => c.trim()).filter(Boolean);

  let token = null;
  const state = { at: now(), mail: null, meetings: null };
  try {
    token = await accessTokenFor(db, env, box, fetcher);
  } catch (e) {
    state.mail = state.meetings = { error: e.message };
  }
  if (token) {
    try {
      state.mail = await captureMail(db, { reader: gmailReader({ token, fetcher }), list, days, self, tz });
    } catch (e) { state.mail = { error: e instanceof MailNotConnected ? 'Google refused HQ\'s mail access. Reconnect Google in HQ setup.' : e.message }; }
    try {
      state.meetings = await captureMeetings(db, { calendar: calendarReader({ token, fetcher }), calendars, list, days, self, tz, nowMs });
    } catch (e) { state.meetings = { error: e.message }; }
  }
  await db.run(
    `INSERT INTO sync_state (source, cursor, updated_at) VALUES ('time', ?, ?)
     ON CONFLICT(source) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at`,
    [JSON.stringify(state), state.at]);
  return { ran: true, ...state };
}

export async function captureIfStale(db, env, { fetcher = fetch, minutes = 60 } = {}) {
  try {
    const prior = await readState(db);
    if (prior?.at && Date.now() - Date.parse(prior.at) < minutes * 60_000) return { ran: false, reason: 'recent' };
    return await captureTime(db, env, { fetcher });
  } catch (e) {
    console.error('hq time capture:', e.message);
    return { ran: false, reason: 'error', error: e.message };
  }
}

// ---------- review ----------

// Suggestions nobody touched for a day are kept as they are. Only ones with a
// project: an unfiled suggestion can't count anywhere until someone files it.
export async function autoKeep(db, { nowMs = Date.now(), hours = KEEP_AFTER_HOURS } = {}) {
  const cutoff = new Date(nowMs - hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const r = await db.run(
    `UPDATE time_entries SET status = 'kept', reviewed_by = 'auto', reviewed_at = ?
     WHERE status = 'draft' AND project_id IS NOT NULL AND at < ? AND created_at < ?`,
    [now(), cutoff, cutoff]);
  return r.changes || 0;
}

// Time Ryan or Kate adds by hand: kept at once, and real time, not a guess.
export async function addEntry(db, { projectId, minutes, title, day, by, tz = 'America/Chicago', nowMs = Date.now() }) {
  const pid = String(projectId || '').trim();
  if (!pid) throw new Error('Pick a project.');
  const mins = Math.round(Number(minutes));
  if (!Number.isFinite(mins) || mins <= 0 || mins > 720) throw new Error('Minutes should be between 1 and 720.');
  const text = String(title || '').trim().slice(0, 200);
  if (!text) throw new Error('Add a short note on what the time was for.');
  const today = localDay(new Date(nowMs).toISOString(), tz);
  const d = day ? String(day).slice(0, 10) : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw new Error('That date doesn\'t look right.');
  if (d > today) throw new Error('Time can only be added for today or earlier.');
  const id = newId('te'), at = d === today ? new Date(nowMs).toISOString() : `${d}T12:00:00.000Z`, t = now();
  await db.run(
    `INSERT INTO time_entries (id, source, source_ref, project_id, title, who, day, at, minutes, estimate, status, reviewed_by, reviewed_at)
     VALUES (?, 'manual', ?, ?, ?, NULL, ?, ?, ?, 0, 'kept', ?, ?)`,
    [id, `manual:${id}`, pid, text, d, at, mins, by || null, t]);
  return db.get('SELECT * FROM time_entries WHERE id = ?', [id]);
}

export async function timeBoard(db) {
  await autoKeep(db);
  await fillContacts(db).catch((e) => console.error('hq contacts:', e.message));
  const [drafts, kept, list, state] = await Promise.all([
    db.all("SELECT * FROM time_entries WHERE status = 'draft' ORDER BY day DESC, at DESC"),
    db.all("SELECT * FROM time_entries WHERE status = 'kept' AND day >= date('now','-30 days') ORDER BY day DESC, at DESC LIMIT 100"),
    contacts(db),
    readState(db),
  ]);
  return { drafts, kept, contacts: list, capture: state };
}

export async function reviewEntry(db, { id, status, projectId, minutes, title, remember, by }) {
  const e = await db.get('SELECT * FROM time_entries WHERE id = ?', [id]);
  if (!e) throw new Error('That entry is no longer here.');
  if (e.collected_at) throw new Error('The tracker already has this entry. Change it there.');
  if (!['kept', 'dismissed', 'draft'].includes(status)) throw new Error('Keep, dismiss or reopen?');
  const pid = projectId === undefined ? e.project_id : (projectId || null);
  if (status === 'kept' && !pid) throw new Error('Pick a project before keeping this entry.');
  const mins = minutes === undefined ? e.minutes : Math.round(Number(minutes));
  if (!Number.isFinite(mins) || mins < 0 || mins > 720) throw new Error('Minutes should be between 0 and 720.');
  const changed = mins !== e.minutes;
  await db.run(
    `UPDATE time_entries SET status = ?, project_id = ?, minutes = ?, title = ?, estimate = ?, reviewed_by = ?, reviewed_at = ?
     WHERE id = ?`,
    [status, pid, mins, String(title ?? e.title).slice(0, 200) || e.title,
     changed ? 0 : e.estimate, status === 'draft' ? null : (by || null), status === 'draft' ? null : now(), id]);
  // Filing an entry can teach HQ where these people belong.
  if (remember && pid && e.who) {
    for (const a of e.who.split(',').map((s) => s.trim()).filter(Boolean)) await addContact(db, { pattern: a, projectId: pid, by });
  }
  return db.get('SELECT * FROM time_entries WHERE id = ?', [id]);
}

// ---------- the tracker's side ----------

export async function collectable(db) {
  await autoKeep(db);
  const rows = await db.all(
    "SELECT * FROM time_entries WHERE status = 'kept' AND collected_at IS NULL ORDER BY at");
  return rows.map((r) => ({
    id: r.id, projectId: r.project_id, kind: 'touch', source: r.source, title: r.title, day: r.day,
    at: Date.parse(r.at), minutes: r.minutes, estimate: !!r.estimate, who: r.who, keptBy: r.reviewed_by,
  }));
}

export async function markCollected(db, ids) {
  if (!Array.isArray(ids) || !ids.length) return 0;
  const at = now();
  let n = 0;
  for (const id of ids.slice(0, 500)) {
    const r = await db.run("UPDATE time_entries SET collected_at = ? WHERE id = ? AND status = 'kept' AND collected_at IS NULL", [at, String(id)]);
    n += r.changes;
  }
  return n;
}
