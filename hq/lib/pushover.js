// Pushover: a second alert channel that can do what browser push can't.
// A high-priority Pushover alert always sounds, ignores Pushover's quiet
// hours, and shows red; an emergency one (priority 2) repeats until someone
// acknowledges it and, with Critical Alerts allowed on iPhone, sounds through
// silent mode and Focus. Browser push stays as it is; this rides alongside.
//
// Knows nothing about HQ, so it can be copied into Studio Desk or a client
// build. Needs two secrets:
//   PUSHOVER_TOKEN     the application's API token (pushover.net, Create an Application)
//   PUSHOVER_USER      the user key, a group key, or several user keys comma-separated
// Optional:
//   PUSHOVER_PRIORITY  -1, 0, 1 or 2; default 1 (high)
//   PUSHOVER_SOUND     a Pushover sound name, e.g. "cashregister"; default the device's choice
// With no token or user every call is a quiet no-op.

export const PUSHOVER_API = 'https://api.pushover.net/1/messages.json';

export const pushoverConfigured = (env = {}) =>
  !!(String(env.PUSHOVER_TOKEN || '').trim() && String(env.PUSHOVER_USER || '').trim());

export function pushoverPriority(env = {}, fallback = 1) {
  const raw = env.PUSHOVER_PRIORITY;
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= -2 && n <= 2 ? n : fallback;
}

// Pushover wants an absolute link; the browser-push message carries a
// relative one. `base` is the site's origin, e.g. https://kernel-collective.com.
function absolute(url, base) {
  if (!url) return null;
  try { return new URL(url, base || 'https://kernel-collective.com').href; } catch { return null; }
}

// The form body Pushover takes. Exported so tests can check it without a network.
export function pushoverForm(env, { title, body, url, urlTitle } = {}, { priority, base, sound } = {}) {
  const p = priority ?? pushoverPriority(env);
  const f = new URLSearchParams();
  f.set('token', String(env.PUSHOVER_TOKEN).trim());
  f.set('user', String(env.PUSHOVER_USER).replace(/\s+/g, ''));
  f.set('message', String(body || title || 'Alert').slice(0, 1024));
  if (title) f.set('title', String(title).slice(0, 250));
  const link = absolute(url, base);
  if (link && link.length <= 512) {
    f.set('url', link);
    f.set('url_title', String(urlTitle || 'Open').slice(0, 100));
  }
  f.set('priority', String(p));
  if (p === 2) { f.set('retry', '60'); f.set('expire', '1800'); }
  const s = sound ?? env.PUSHOVER_SOUND;
  if (s) f.set('sound', String(s).trim());
  return f;
}

// One message to everyone on PUSHOVER_USER. Never throws: the answer says
// whether it went and, if not, Pushover's own reason.
export async function sendPushover(env, message, { fetcher = fetch, priority, base, sound } = {}) {
  if (!pushoverConfigured(env)) return { configured: false, sent: false };
  let res, data = {};
  try {
    res = await fetcher(PUSHOVER_API, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: pushoverForm(env, message, { priority, base, sound }).toString(),
    });
    data = await res.json().catch(() => ({}));
  } catch (e) {
    return { configured: true, sent: false, error: `Pushover unreachable: ${e.message}` };
  }
  if (res.ok && data.status === 1) return { configured: true, sent: true, request: data.request, receipt: data.receipt || null };
  const why = (data.errors || []).join('; ') || `HTTP ${res.status}`;
  return { configured: true, sent: false, error: res.status === 429 ? `Pushover monthly limit reached (${why})` : why };
}
