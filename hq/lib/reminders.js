// Alerts that aren't new leads: the morning brief, and follow-ups coming due.
// Both reuse notifyAll (browser push to every subscribed device) and claim an
// event first, so a retried push or a second pinger never alerts twice.
// No migration: everything is a row in the events log.
import { notifyAll, pushConfigured, recordAlert } from './push.js';
import { pushoverConfigured, sendPushover } from './pushover.js';
import { siteUrl } from './brief.js';
import { newId, now } from './events.js';
import { localDay } from './time.js';

const tzOf = (env) => env.HQ_TZ || 'America/Chicago';
const anyConfigured = (env) => pushConfigured(env) || pushoverConfigured(env);

// Browser push to every device and, when its secrets are set, Pushover.
async function notifyEverywhere(db, env, key, msg, { fetcher = fetch, urlTitle = 'Open HQ' } = {}) {
  const [web, pushover] = await Promise.all([
    pushConfigured(env) ? notifyAll(db, env, msg, { fetcher }) : { configured: false, sent: 0, removed: 0, failed: 0 },
    pushoverConfigured(env) ? sendPushover(env, { ...msg, urlTitle }, { fetcher, base: siteUrl(env) }) : { configured: false, sent: false },
  ]);
  await recordAlert(db, key, { ...web, pushover });
  return { ...web, configured: true, pushover };
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function localHour(ms, tz) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
}

// One row per (source, key); true only for the caller that inserted it.
async function claim(db, kind, source, key, payload) {
  const r = await db.run(
    `INSERT INTO events (id, kind, source, source_key, occurred_at, payload_json) VALUES (?,?,?,?,?,?)
     ON CONFLICT(source, source_key) DO NOTHING`,
    [newId('ev'), kind, source, key, now(), payload ? JSON.stringify(payload) : null]);
  return !!r.changes;
}

/* ---------- morning brief ---------- */

// The tracker's morning run sends { day, text, headline? }. HQ keeps the text
// (so the alert opens to it, no Claude sign-in) and alerts once per day.
export async function receiveMorningBrief(db, env, brief = {}, { fetcher = fetch } = {}) {
  const text = String(brief.text || '').trim().slice(0, 6000);
  if (!text) throw new Error('A morning brief needs its text.');
  const day = DAY.test(String(brief.day || '')) ? brief.day : localDay(new Date().toISOString(), tzOf(env));
  const headline = String(brief.headline || '').trim().slice(0, 180)
    || text.split('\n').map((l) => l.replace(/^[\s•*#-]+/, '').trim()).filter(Boolean).slice(0, 2).join('\n').slice(0, 180);
  const fresh = await claim(db, 'brief.morning', 'tracker', `brief:${day}`, { day, text, headline });
  if (!fresh) return { day, stored: false, skipped: 'already have this day', sent: 0 };
  const sent = anyConfigured(env)
    ? await notifyEverywhere(db, env, `brief-result:${day}`, { title: 'Morning brief', body: headline, url: `/hq/?brief=${day}`, tag: 'brief' }, { fetcher, urlTitle: 'Read it in HQ' })
    : { configured: false, sent: 0 };
  return { day, stored: true, sent: sent.sent || 0, push: sent };
}

export async function morningBrief(db, day) {
  const row = DAY.test(String(day || ''))
    ? await db.get("SELECT payload_json, occurred_at FROM events WHERE source = 'tracker' AND source_key = ?", [`brief:${day}`])
    : await db.get("SELECT payload_json, occurred_at FROM events WHERE source = 'tracker' AND kind = 'brief.morning' ORDER BY occurred_at DESC LIMIT 1");
  if (!row) return null;
  try { return { ...JSON.parse(row.payload_json), at: row.occurred_at }; } catch { return null; }
}

/* ---------- follow-ups coming due ---------- */

// Leads with a next step due today or earlier (not in a stopped lane or done
// with), and tracker projects whose next touch is today or earlier.
export async function followUpsDue(db, today) {
  const leads = await db.all(
    `SELECT id, name, business, next_step, due_date FROM leads
     WHERE due_date IS NOT NULL AND due_date <= ? AND stage NOT IN ('nofit','paused','alumni')
     ORDER BY due_date, business`, [today]);
  let projects = [];
  try {
    const rows = await db.all(`SELECT id, name, stage, next_step, detail FROM tracker_projects
                               WHERE stage IS NULL OR stage NOT IN ('paused','closed')`);
    projects = rows.map((r) => {
      let d = {}; try { d = JSON.parse(r.detail || '{}') || {}; } catch {}
      return { id: r.id, name: r.name, next: r.next_step, due: d.nextTouch };
    }).filter((p) => DAY.test(String(p.due || '')) && p.due <= today).sort((a, b) => a.due.localeCompare(b.due));
  } catch { projects = []; } // before migration 0013 there is no detail column
  return {
    leads: leads.map((l) => ({ id: l.id, name: l.business || l.name, next: l.next_step, due: l.due_date })),
    projects,
  };
}

const short = (d, today) => d === today ? 'today' : `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

export function followUpMessage({ leads, projects }, today) {
  const items = [...leads.map((l) => ({ ...l, kind: 'lead' })), ...projects.map((p) => ({ ...p, kind: 'project' }))];
  const n = items.length;
  const title = n === 1 ? 'Follow-up due' : `${n} follow-ups due`;
  const lines = items.slice(0, 4).map((i) => `${i.name}${i.next ? ` · ${i.next}` : ''} (${short(i.due, today)})`);
  if (n > 4) lines.push(`and ${n - 4} more`);
  const url = n === 1 && leads.length === 1 ? `/hq/?lead=${encodeURIComponent(leads[0].id)}` : '/hq/';
  return { title, body: lines.join('\n').slice(0, 180), url, tag: 'due' };
}

// One digest a day, from the first ping at or after HQ_ALERT_HOUR (default 7)
// local time. Nothing due means nothing sent and nothing claimed, so a due
// date added later in the day still gets its alert on a later ping.
export async function alertFollowUps(db, env, { nowMs = Date.now(), fetcher = fetch } = {}) {
  if (!anyConfigured(env)) return { configured: false, sent: 0 };
  const tz = tzOf(env);
  const hour = Number.isFinite(Number(env.HQ_ALERT_HOUR)) && env.HQ_ALERT_HOUR !== undefined ? Number(env.HQ_ALERT_HOUR) : 7;
  if (localHour(nowMs, tz) < hour) return { configured: true, sent: 0, skipped: 'too early' };
  const today = localDay(new Date(nowMs).toISOString(), tz);
  const due = await followUpsDue(db, today);
  const n = due.leads.length + due.projects.length;
  if (!n) return { configured: true, sent: 0, skipped: 'nothing due' };
  const msg = followUpMessage(due, today);
  if (!(await claim(db, 'alert.sent', 'push', `due:${today}`, { count: n }))) return { configured: true, sent: 0, skipped: 'already alerted today' };
  const out = await notifyEverywhere(db, env, `due-result:${today}`, msg, { fetcher });
  return { ...out, due: n };
}
