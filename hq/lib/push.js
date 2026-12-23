// Push alerts for HQ: who is subscribed, and what a new lead sounds like.
// The crypto is in webpush.js; this is the storage and the wording.
//
// Needs VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (Pages secrets) and, optionally,
// VAPID_SUBJECT (defaults to mailto:NOTIFY_EMAIL). With no keys every call
// here is a quiet no-op: an alert is never worth failing a scan over.

import { sendPush, checkEndpoint } from './webpush.js';
import { newId, now } from './events.js';
import { pushoverConfigured, pushoverPriority, sendPushover } from './pushover.js';
import { siteUrl } from './brief.js';

export const pushConfigured = (env = {}) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

function vapid(env) {
  return {
    publicKey: String(env.VAPID_PUBLIC_KEY).trim(),
    privateKey: String(env.VAPID_PRIVATE_KEY).trim(),
    subject: env.VAPID_SUBJECT || `mailto:${env.NOTIFY_EMAIL || 'hello@kernel-collective.com'}`,
  };
}

const deviceRow = (r) => ({ endpoint: r.endpoint, label: r.label, user: r.user_email,
  since: r.created_at, lastOk: r.last_ok_at, lastError: r.last_error, failures: r.failures });

export async function pushStatus(db, env) {
  const rows = await db.all('SELECT * FROM push_subscriptions ORDER BY created_at');
  return { configured: pushConfigured(env), publicKey: env.VAPID_PUBLIC_KEY ? String(env.VAPID_PUBLIC_KEY).trim() : null,
           devices: rows.map(deviceRow), lastLeadAlert: await lastLeadAlert(db).catch(() => null),
           lastAlert: await lastAlert(db).catch(() => null),
           pushover: { configured: pushoverConfigured(env), priority: pushoverPriority(env) } };
}

export async function subscribe(db, { subscription, label, user }) {
  const endpoint = subscription?.endpoint;
  const { p256dh, auth } = subscription?.keys || {};
  if (!endpoint || !p256dh || !auth) throw new Error("That browser didn't hand over a complete subscription.");
  if (!checkEndpoint(endpoint)) throw new Error("That subscription doesn't point at a known push service.");
  const name = String(label || '').trim().slice(0, 60) || null;
  await db.run(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_email, label) VALUES (?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
       user_email = excluded.user_email, label = excluded.label, failures = 0, last_error = NULL`,
    [endpoint, p256dh, auth, user || null, name]);
  return deviceRow(await db.get('SELECT * FROM push_subscriptions WHERE endpoint = ?', [endpoint]));
}

export async function unsubscribe(db, endpoint) {
  if (!endpoint) throw new Error('Which device?');
  const r = await db.run('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
  return { removed: r.changes };
}

// Send one message to every subscribed device, or just `only` (an endpoint).
// Gone subscriptions are deleted; other failures are counted and kept, so a
// push service having a bad minute doesn't silently unsubscribe anyone.
export async function notifyAll(db, env, message, { only = null, fetcher = fetch } = {}) {
  if (!pushConfigured(env)) return { configured: false, sent: 0, removed: 0, failed: 0 };
  const rows = only
    ? await db.all('SELECT * FROM push_subscriptions WHERE endpoint = ?', [only])
    : await db.all('SELECT * FROM push_subscriptions');
  const keys = vapid(env);
  const out = { configured: true, sent: 0, removed: 0, failed: 0, errors: [] };
  await Promise.all(rows.map(async (r) => {
    let res;
    try {
      res = await sendPush({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, message, keys,
        { topic: message.tag, fetcher });
    } catch (e) {
      res = { ok: false, gone: false, error: e.message };
    }
    if (res.ok) {
      out.sent++;
      await db.run('UPDATE push_subscriptions SET last_ok_at = ?, failures = 0, last_error = NULL WHERE endpoint = ?', [now(), r.endpoint]);
    } else if (res.gone) {
      out.removed++;
      await db.run('DELETE FROM push_subscriptions WHERE endpoint = ?', [r.endpoint]);
    } else {
      out.failed++;
      out.errors.push(`${r.label || 'device'}: ${res.error}`);
      await db.run('UPDATE push_subscriptions SET failures = failures + 1, last_error = ? WHERE endpoint = ?',
        [String(res.error || 'failed').slice(0, 300), r.endpoint]);
    }
  }));
  return out;
}

const SOURCE_TITLES = {
  scan: 'New Lab scan', 'lab-inquiry': 'New Lab inquiry', 'core-inquiry': 'New Suite inquiry',
  contact: 'New inquiry', referral: 'New referral', manual: 'New lead',
};

function intake(lead) {
  try { return JSON.parse(lead.intake_json || '{}') || {}; } catch { return {}; }
}

// What the phone shows. The url is relative: the service worker opens it on
// whichever HQ origin the device subscribed from. Short on purpose: a lock screen cuts at about two
// lines, and the lead itself is one tap away.
export function leadMessage(lead) {
  const who = [lead.business, lead.name].filter(Boolean);
  const unique = who.filter((v, i) => who.findIndex((w) => String(w).toLowerCase() === String(v).toLowerCase()) === i);
  const i = intake(lead);
  const want = i.room ? `Wants room for: ${i.room}` : (i.stuck ? `Stuck on: ${i.stuck}` : '');
  const review = lead.brief_status === 'pending' ? 'Brief waiting for your review.' : '';
  const title = SOURCE_TITLES[lead.source] || 'New lead';
  const body = [unique.join(' · ') || 'Someone new', want || review].filter(Boolean).join('\n').slice(0, 180);
  return { title, body, url: `/hq/?lead=${encodeURIComponent(lead.id)}`, tag: `lead-${lead.id}` };
}

// Alert once per lead, however often the caller retries: the events log is
// unique on (source, source_key) and append-only, so the insert is the lock.
// Both channels go out on the one claim: browser push to every subscribed
// device, and Pushover (if its secrets are set) to everyone on PUSHOVER_USER.
export async function alertNewLead(db, env, leadOrId, { fetcher = fetch } = {}) {
  const web = pushConfigured(env), po = pushoverConfigured(env);
  if (!web && !po) return { configured: false, sent: 0 };
  const lead = typeof leadOrId === 'string'
    ? await db.get('SELECT * FROM leads WHERE id = ?', [leadOrId]) : leadOrId;
  if (!lead) return { configured: true, sent: 0, skipped: 'no lead' };
  const claimed = await db.run(
    `INSERT INTO events (id, kind, source, source_key, lead_id, occurred_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(source, source_key) DO NOTHING`,
    [newId('ev'), 'alert.sent', 'push', `lead:${lead.id}`, lead.id, now()]);
  if (!claimed.changes) return { configured: true, sent: 0, skipped: 'already alerted' };
  const msg = leadMessage(lead);
  const [out, pushover] = await Promise.all([
    web ? notifyAll(db, env, msg, { fetcher }) : { configured: false, sent: 0, removed: 0, failed: 0 },
    po ? sendPushover(env, { ...msg, urlTitle: 'Open in HQ' }, { fetcher, base: siteUrl(env) }) : { configured: false, sent: false },
  ]);
  if (pushover.configured && !pushover.sent) console.error('pushover lead alert failed', pushover.error);
  // What happened, kept on the log so Setup can show the last lead alert's
  // outcome: a missed alert should be explainable without reading Worker logs.
  await recordAlert(db, `lead-result:${lead.id}`, { ...out, pushover }, lead.id);
  return { ...out, configured: true, pushover };
}

// One 'alert.result' row per alert (new lead, morning brief, follow-ups), so
// HQ can say whether alerts are getting out. Never stops the alert itself.
export async function recordAlert(db, key, { sent, failed, removed, errors, pushover = {} }, leadId = null) {
  await db.run(
    `INSERT INTO events (id, kind, source, source_key, lead_id, occurred_at, payload_json) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(source, source_key) DO NOTHING`,
    [newId('ev'), 'alert.result', 'push', key, leadId, now(),
     JSON.stringify({ sent, failed, removed, errors: (errors || []).slice(0, 3),
       pushover: pushover.configured ? (pushover.sent ? 'sent' : pushover.error || 'failed') : null })]).catch(() => {});
}

// A Pushover test from Setup. High priority unless PUSHOVER_PRIORITY says
// otherwise, so the test sounds the way a real lead would.
export async function pushoverTest(env, { fetcher = fetch } = {}) {
  return sendPushover(env, { title: 'Kernel HQ', body: 'Pushover is on. New leads will show up here too.', url: '/hq/', urlTitle: 'Open HQ' },
    { fetcher, base: siteUrl(env) });
}

async function lastLeadAlert(db) {
  const r = await db.get(
    `SELECT e.occurred_at, e.payload_json, l.business, l.name FROM events e LEFT JOIN leads l ON l.id = e.lead_id
     WHERE e.source = 'push' AND e.kind = 'alert.result' AND e.lead_id IS NOT NULL ORDER BY e.occurred_at DESC LIMIT 1`);
  if (!r) return null;
  let p = {}; try { p = JSON.parse(r.payload_json || '{}') || {}; } catch {}
  return { at: r.occurred_at, who: r.business || r.name || null, sent: p.sent || 0, failed: p.failed || 0,
           removed: p.removed || 0, errors: p.errors || [], pushover: p.pushover || null };
}

// The newest alert of any kind. "ok" means at least one channel took it; HQ
// can't see whether the phone then showed it.
async function lastAlert(db) {
  const r = await db.get(
    "SELECT occurred_at, payload_json FROM events WHERE source = 'push' AND kind = 'alert.result' ORDER BY occurred_at DESC, rowid DESC LIMIT 1");
  if (!r) return null;
  let p = {}; try { p = JSON.parse(r.payload_json || '{}') || {}; } catch {}
  const ok = p.sent > 0 || p.pushover === 'sent';
  const why = ok ? null : (p.errors || [])[0] || p.pushover || (p.removed ? 'the only subscription had expired' : 'no devices were subscribed then');
  return { at: r.occurred_at, ok, why };
}
