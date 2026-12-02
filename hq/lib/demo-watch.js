// Demo Watch.
//
// The demos sit behind Cloudflare Access, which means the record of who opened
// what already exists — written by the thing standing in front of them. This
// pulls it in and joins it to the lead, so "Brass Kettle opened Roast Desk
// twice last week" is on the board before the follow-up call rather than after.
//
// What the data can and cannot say, kept straight here so nothing downstream
// overstates it: Access logs an *authentication*, not a page view. A session
// that lasts a day is one row however many times the page is opened. So the
// honest unit is days-it-was-opened-on, not a view count.

import { recordEvent, addNote, newId, now } from './events.js';

const API = 'https://api.cloudflare.com/client/v4';
const OVERLAP_MINUTES = 90;   // re-ask for a window we have seen, since the
                              // natural key makes a duplicate a no-op and a
                              // gap would be silent

export class AccessLogsNotConfigured extends Error {
  constructor(message) { super(message); this.name = 'AccessLogsNotConfigured'; }
}

export async function registerApp(db, { appUid, name, appDomain = null, buildSlug = null, internal = 0 }) {
  if (!appUid || !name) throw new Error('An app needs its Access app id and a name.');
  const existing = await db.get('SELECT * FROM access_apps WHERE app_uid = ?', [appUid]);
  if (existing) {
    await db.run('UPDATE access_apps SET name = ?, app_domain = ?, build_slug = ?, internal = ? WHERE app_uid = ?',
      [name, appDomain, buildSlug, internal ? 1 : 0, appUid]);
  } else {
    await db.run(
      'INSERT INTO access_apps (id, app_uid, app_domain, name, build_slug, internal) VALUES (?,?,?,?,?,?)',
      [newId('app'), appUid, appDomain, name, buildSlug, internal ? 1 : 0]);
  }
  return db.get('SELECT * FROM access_apps WHERE app_uid = ?', [appUid]);
}

export async function demoWatch(db, { days = 90 } = {}) {
  return db.all(
    `SELECT * FROM v_demo_watch WHERE last_open > strftime('%Y-%m-%dT%H:%M:%SZ','now', ?) ORDER BY last_open DESC`,
    [`-${Number(days)} days`]);
}

async function leadForEmail(db, email) {
  const direct = await db.get(
    `SELECT * FROM leads WHERE lower(email) = lower(?) ORDER BY closed_at IS NOT NULL, created_at DESC LIMIT 1`,
    [email]);
  if (direct) return direct;
  const domain = (email.split('@')[1] || '').toLowerCase();
  if (!domain) return null;
  const generic = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'me.com'];
  if (generic.includes(domain)) return null;
  const org = await db.get('SELECT * FROM orgs WHERE lower(email_domain) = ?', [domain]);
  if (!org) return null;
  return db.get(
    'SELECT * FROM leads WHERE org_id = ? AND closed_at IS NULL ORDER BY created_at DESC LIMIT 1',
    [org.id]);
}

// One row per authentication. Idempotent on (email, app, time, ray id), so an
// overlapping window costs nothing.
export async function ingestAccessLogs(db, entries, { team = [] } = {}) {
  const ours = new Set(team.map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const result = { seen: 0, stored: 0, matched: 0, unmatched: 0, team: 0, apps: new Set() };

  for (const raw of entries) {
    const email = String(raw.user_email ?? '').trim().toLowerCase();
    const appUid = String(raw.app_uid ?? '').trim();
    const at = raw.created_at ? new Date(raw.created_at).toISOString().replace(/\.\d{3}Z$/, 'Z') : null;
    if (!email || !appUid || !at) continue;
    result.seen++;
    result.apps.add(appUid);

    const isTeam = ours.has(email);
    const lead = isTeam ? null : await leadForEmail(db, email);
    const person = await db.get('SELECT * FROM people WHERE lower(email) = lower(?)', [email]);

    const before = await db.get(
      `SELECT id FROM access_events WHERE email = ? AND app_uid = ? AND occurred_at = ? AND COALESCE(ray_id,'') = ?`,
      [email, appUid, at, raw.ray_id ?? '']);
    if (before) continue;

    await db.run(
      `INSERT INTO access_events (id, app_uid, app_domain, email, allowed, action, ip_address, ray_id, team, lead_id, person_id, occurred_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [newId('ax'), appUid, raw.app_domain ?? null, email, raw.allowed ? 1 : 0,
       raw.action ?? null, raw.ip_address ?? null, raw.ray_id ?? null,
       isTeam ? 1 : 0, lead?.id ?? null, person?.id ?? null, at]);
    result.stored++;
    if (isTeam) { result.team++; continue; }
    if (lead) result.matched++; else result.unmatched++;

    if (!lead || !raw.allowed) continue;
    const app = await db.get('SELECT * FROM access_apps WHERE app_uid = ?', [appUid]);
    if (app?.internal) continue;
    const label = app?.name || raw.app_domain || appUid;
    const day = at.slice(0, 10);

    // Once per lead, per app, per day — the unit the logs can honestly support.
    const written = await recordEvent(db, {
      kind: 'demo.opened', source: 'access-logs',
      source_key: `${lead.id}:${appUid}:${day}`,
      lead_id: lead.id, org_id: lead.org_id, person_id: person?.id ?? null,
      occurred_at: at,
      payload: { app: label, app_uid: appUid, email },
    });
    if (written && written.occurred_at === at) {
      await addNote(db, { lead_id: lead.id, kind: 'system', by: 'access-logs', at,
        text: `Opened ${label}.` });
    }
  }
  result.apps = [...result.apps];
  return result;
}

export async function pullAccessLogs(db, env, { fetcher = fetch, limit = 500, sinceDays = 7 } = {}) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) {
    throw new AccessLogsNotConfigured(
      'Set CF_ACCOUNT_ID and CF_API_TOKEN (Access: Audit Logs, read) before pulling Access logs.');
  }
  const latest = await db.get('SELECT max(occurred_at) AS at FROM access_events');
  const since = latest?.at
    ? new Date(Date.parse(latest.at) - OVERLAP_MINUTES * 60_000).toISOString()
    : new Date(Date.now() - sinceDays * 864e5).toISOString();

  const query = new URLSearchParams({
    since, until: new Date().toISOString(), limit: String(limit), direction: 'desc',
  });
  const response = await fetcher(
    `${API}/accounts/${env.CF_ACCOUNT_ID}/access/logs/access_requests?${query}`,
    { headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' } });

  if (response.status === 401 || response.status === 403) {
    throw new AccessLogsNotConfigured(
      'Cloudflare refused the API token. It needs Account · Access: Audit Logs · Read.');
  }
  if (!response.ok) throw new Error(`Cloudflare answered ${response.status} for the Access logs.`);
  const payload = await response.json();
  if (payload.success === false) {
    throw new Error(payload.errors?.[0]?.message || 'Cloudflare refused the Access log query.');
  }
  const result = await ingestAccessLogs(db, payload.result ?? [], {
    team: String(env.ACCESS_EMAILS ?? '').split(','),
  });
  return { since, ...result };
}

// Called after a board load, like the mail sync. Swallows its own errors: the
// board must not depend on Cloudflare's API being reachable.
export async function pullIfStale(db, env, { fetcher = fetch, minutes = 30 } = {}) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return { ran: false, reason: 'not configured' };
  const last = await db.get(
    "SELECT max(created_at) AS at FROM access_events");
  if (last?.at && Date.now() - Date.parse(last.at) < minutes * 60_000) {
    return { ran: false, reason: 'recent' };
  }
  try {
    return { ran: true, ...(await pullAccessLogs(db, env, { fetcher })) };
  } catch (e) {
    console.error('hq access logs:', e.message);
    return { ran: false, reason: 'error', error: e.message };
  }
}
