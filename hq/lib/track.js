// The visit beacon.
//
// One row per visit, written from the site's own origin. The visitor id lives
// in a first-party HttpOnly cookie, which is the whole trick: the scan posts
// from the same browser, so the cookie arrives with the submission and the
// lead can be joined to where that person came from — with nothing in a form
// field and no id exposed to the page.
//
// Bots are flagged rather than dropped, for the same reason an out-of-office
// is flagged rather than dropped: the views exclude them, and keeping the row
// means the exclusion can be checked.

import { newId, now } from './events.js';

export const COOKIE = 'kernel_v';
const DEDUPE_MINUTES = 30;

const BOTS = /bot|crawl|spider|slurp|bingpreview|headless|phantom|curl|wget|python-requests|facebookexternalhit|preview|monitor|pingdom|uptime|lighthouse|gptbot|claudebot|ccbot/i;

// Which build a path belongs to, so "saw a build page" is a fact rather than a
// guess. Extend as the lab grows.
const BUILDS = [
  [/^\/hq(\/|$)/, null],                  // ours; never a funnel step
  [/roast/i, 'roast-desk'],
  [/flight.?deck/i, 'flight-deck'],
  [/studio.?desk|feral|lunisa/i, 'studio-desk'],
  [/moberg|back.?office/i, 'matt-moberg'],
  [/jobquest/i, 'jobquest'],
  [/double.?cup/i, 'double-cup'],
  [/farm/i, 'farm-of-dreams'],
  [/lab(\/|$)/i, 'lab'],
];

export function buildFor(path = '') {
  for (const [pattern, slug] of BUILDS) if (pattern.test(path)) return slug;
  return null;
}

export const visitorFromCookie = (header = '') => {
  const hit = String(header).match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{8,64})`));
  return hit ? hit[1] : null;
};

export const newVisitor = () => newId('v') + newId('x').slice(-6);

const clip = (value, max = 300) => {
  const text = String(value ?? '').trim();
  return text ? text.slice(0, max) : null;
};

export async function recordVisit(db, {
  visitor, path, referrer, utm = {}, country = null, userAgent = '', at = now(),
}) {
  if (!visitor || !path) throw new Error('A visit needs a visitor and a path.');
  const bot = BOTS.test(String(userAgent)) ? 'user agent' : null;

  // A refresh is not a visit. Within the window, the same visitor on the same
  // path is the same arrival.
  const recent = await db.get(
    `SELECT id FROM visits WHERE visitor = ? AND path = ? AND occurred_at > ?`,
    [visitor, clip(path, 300), new Date(Date.parse(at) - DEDUPE_MINUTES * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')]);
  if (recent) return { stored: false, reason: 'recent' };

  await db.run(
    `INSERT INTO visits (id, visitor, path, build_slug, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, country, bot, occurred_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [newId('vis'), visitor, clip(path, 300), buildFor(path), clip(referrer, 300),
     clip(utm.source, 80), clip(utm.medium, 80), clip(utm.campaign, 120),
     clip(utm.content, 120), clip(utm.term, 120), clip(country, 8), bot, at]);
  return { stored: true, bot };
}

export async function funnel(db, { days = 90 } = {}) {
  return {
    bySource: await db.all('SELECT * FROM v_funnel ORDER BY visitors DESC'),
    recent: await db.all(
      `SELECT substr(occurred_at, 1, 10) AS day, count(DISTINCT visitor) AS visitors,
              count(DISTINCT CASE WHEN build_slug IS NOT NULL THEN visitor END) AS on_a_build
       FROM visits WHERE bot IS NULL AND occurred_at > strftime('%Y-%m-%dT%H:%M:%SZ','now', ?)
       GROUP BY day ORDER BY day DESC`, [`-${Number(days)} days`]),
  };
}

// Called when a lead is created from a submission that carried a cookie.
export async function attributeLead(db, leadId, visitor) {
  if (!leadId || !visitor) return null;
  await db.run('UPDATE leads SET visitor = ? WHERE id = ? AND visitor IS NULL', [visitor, leadId]);
  return db.get('SELECT * FROM v_first_touch WHERE visitor = ?', [visitor]);
}
