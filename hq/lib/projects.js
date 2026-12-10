// The project list from the Kernel projects tracker in Claude.
//
// The tracker is the source of truth and pushes its whole list; HQ stores it
// as given and shows it beside the leads. Nothing here edits a project.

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
    position: i,
  };
}

const COLS = ['id', 'name', 'client', 'arm', 'stage', 'built', 'heat', 'status', 'next_step',
  'steps_open', 'steps_doing', 'steps_blocked', 'steps_done', 'url', 'position', 'synced_at'];
const INSERT = `INSERT INTO tracker_projects (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`;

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
  await db.batch([
    { sql: 'DELETE FROM tracker_projects', params: [] },
    ...rows.map((r) => ({ sql: INSERT, params: COLS.map((c) => (c === 'synced_at' ? now : r[c])) })),
  ]);
  return { projects: rows.length, syncedAt: now };
}

// Hottest first, then the tracker's own order.
export async function trackerProjects(db) {
  const rows = await db.all('SELECT * FROM tracker_projects ORDER BY heat DESC, position, name');
  return { projects: rows, syncedAt: rows.length ? rows[0].synced_at : null };
}
