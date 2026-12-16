// The project list from the Kernel projects tracker in Claude.
//
// The tracker is the source of truth and pushes its whole list; HQ stores it
// as given and shows it beside the leads. Nothing here edits a project.
//
// Each project may also carry its full record (summary, contact, steps and
// recent work), so HQ can open a project without a Claude sign-in. That goes
// in the detail column as cleaned JSON.

export const MAX_PROJECTS = 200;

const ARMS = new Set(['lab', 'suite', 'house', 'teach', 'personal']);
const STAGES = new Set(['pipeline', 'discovery', 'building', 'care', 'paused', 'closed']);
const BUILT = new Set(['idea', 'mockup', 'prototype', 'demo', 'live']);

const text = (v, max) => {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim().slice(0, max);
  return s || null;
};
const count = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10000) : 0;
};
const oneOf = (set, v) => (set.has(v) ? v : null);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const ms = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };
const https = (v) => { const u = text(v, 500); return u && /^https:\/\//.test(u) ? u : null; };
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);

export const MAX_TASKS = 80;
export const MAX_ACTIVITY = 20;
const TASK_STATUS = new Set(['backlog', 'next', 'doing', 'done']);
const ACT_KIND = new Set(['pr', 'commits', 'ship', 'time', 'touch']);

// The record behind a project, or null when the push sent none.
export function cleanDetail(p) {
  const tasks = list(p.tasks).slice(0, MAX_TASKS).map((t) => ({
    title: text(t.title, 200),
    status: oneOf(TASK_STATUS, t.status) || 'backlog',
    blocked: t.blocked ? true : undefined,
    due: day(t.due) || undefined,
    notes: text(t.notes, 400) || undefined,
    doneAt: ms(t.doneAt) || undefined,
  })).filter((t) => t.title);
  const activity = list(p.activity).slice(0, MAX_ACTIVITY).map((a) => ({
    title: text(a.title, 200),
    kind: oneOf(ACT_KIND, a.kind) || undefined,
    at: ms(a.at),
    minutes: count(a.minutes) || undefined,
    estimate: a.estimate ? true : undefined,
    url: https(a.url) || undefined,
  })).filter((a) => a.title && a.at);
  const links = list(p.links).slice(0, 12).map((l) => ({ label: text(l.label, 80), url: https(l.url) })).filter((l) => l.url);
  const value = Number(p.value), odds = Number(p.odds);
  const d = {
    summary: text(p.summary, 1200) || undefined,
    contact: text(p.contact, 200) || undefined,
    lead: text(p.lead, 120) || undefined,
    lastTouch: day(p.lastTouch) || undefined,
    nextTouch: day(p.nextTouch) || undefined,
    value: Number.isFinite(value) && value > 0 ? Math.round(value) : undefined,
    odds: Number.isFinite(odds) && odds >= 0 && odds <= 100 ? Math.round(odds) : undefined,
    minutes: count(p.minutes) || undefined,
    links: links.length ? links : undefined,
    tasks: tasks.length ? tasks : undefined,
    activity: activity.length ? activity : undefined,
  };
  const json = JSON.stringify(d);
  return json === '{}' ? null : json;
}

export function cleanProject(p, i) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error(`Project ${i + 1} isn't an object.`);
  const id = text(p.id, 80);
  const name = text(p.name, 160);
  if (!id || !name) throw new Error(`Project ${i + 1} needs an id and a name.`);
  const heat = Math.round(Number(p.heat));
  const steps = p.steps && typeof p.steps === 'object' ? p.steps : {};
  const url = text(p.url, 500);
  return {
    id, name,
    client: text(p.client, 160),
    arm: oneOf(ARMS, p.arm),
    stage: oneOf(STAGES, p.stage),
    built: oneOf(BUILT, p.built),
    heat: Number.isFinite(heat) ? Math.min(5, Math.max(0, heat)) : 0,
    status: text(p.status, 300),
    next_step: text(p.next, 200),
    steps_open: count(steps.open),
    steps_doing: count(steps.doing),
    steps_blocked: count(steps.blocked),
    steps_done: count(steps.done),
    // Only a link the browser can open safely; anything else is dropped.
    url: url && /^https:\/\//.test(url) ? url : null,
    detail: cleanDetail(p),
    position: i,
  };
}

const COLS = ['id', 'name', 'client', 'arm', 'stage', 'built', 'heat', 'status', 'next_step',
  'steps_open', 'steps_doing', 'steps_blocked', 'steps_done', 'url', 'detail', 'position', 'synced_at'];

// Until migration 0013 is applied the table has no detail column. A push
// then stores the summary rows as before instead of failing outright.
async function columns(db) {
  const rows = await db.all('PRAGMA table_info(tracker_projects)');
  const have = new Set(rows.map((r) => r.name));
  return COLS.filter((c) => have.has(c));
}

// Replace the whole list in one transaction. Validation runs first, so a bad
// push changes nothing.
export async function ingestProjects(db, list, now = new Date().toISOString()) {
  if (!Array.isArray(list)) throw new Error('Expected a list of projects.');
  if (list.length > MAX_PROJECTS) throw new Error(`At most ${MAX_PROJECTS} projects in one push.`);
  const rows = list.map(cleanProject);
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.id)) throw new Error(`Project id ${r.id} appears twice.`);
    seen.add(r.id);
  }
  const cols = await columns(db);
  const insert = `INSERT INTO tracker_projects (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  await db.batch([
    { sql: 'DELETE FROM tracker_projects', params: [] },
    ...rows.map((r) => ({ sql: insert, params: cols.map((c) => (c === 'synced_at' ? now : r[c])) })),
  ]);
  return { projects: rows.length, syncedAt: now };
}

// Hottest first, then the tracker's own order.
export async function trackerProjects(db) {
  const rows = await db.all('SELECT * FROM tracker_projects ORDER BY heat DESC, position, name');
  const projects = rows.map(({ detail, ...r }) => {
    let d = null;
    try { d = detail ? JSON.parse(detail) : null; } catch { d = null; }
    return { ...r, detail: d };
  });
  return { projects, syncedAt: rows.length ? rows[0].synced_at : null };
}
