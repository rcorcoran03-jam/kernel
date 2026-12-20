// POST /api/hq/sync   pull the mailbox now.
// POST /api/hq/sync   { projects: [...] }  store the Claude tracker's project
//                     list instead (see hq/lib/projects.js).
// POST /api/hq/sync   { time: 'collect' }  kept time entries not yet in the tracker
// POST /api/hq/sync   { time: 'collected', ids: [...] }  the tracker stored these
// POST /api/hq/sync   { brief: { day, text, headline? } }  the morning brief: kept, and alerted once
//
// Cloudflare Pages has no cron trigger, so there are two ways in and neither
// is required: HQ syncs itself after a board load when the last sync is stale
// (see functions/api/hq.js), and this endpoint lets something outside — a
// scheduled Worker, or any pinger — ask for one. Authorised by a bearer token
// so it does not need an Access session, or by Access for a person.
import { d1Adapter } from '../../../hq/lib/db.js';
import { identify } from '../../../hq/lib/access.js';
import { syncMailbox } from '../../../hq/lib/mail-sync.js';
import { ingestProjects } from '../../../hq/lib/projects.js';
import { captureTime, collectable, markCollected } from '../../../hq/lib/time.js';
import { receiveMorningBrief, alertFollowUps } from '../../../hq/lib/reminders.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

// Constant-time-ish compare, so a wrong token leaks nothing by how fast it fails.
function sameToken(given, expected) {
  if (!given || !expected || given.length !== expected.length) return false;
  let differences = 0;
  for (let i = 0; i < given.length; i++) differences |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return differences === 0;
}

async function run({ request, env }) {
  const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const byToken = !!env.HQ_SYNC_TOKEN && sameToken(bearer, env.HQ_SYNC_TOKEN);
  if (!byToken) {
    const who = await identify(request, env);
    if (!who.ok) return json({ status: 'error', message: 'Not allowed.' }, 401);
  }
  if (!env.DB) return json({ status: 'error', message: "HQ isn't connected to its database yet." }, 503);

  // The tracker push shares this route, and so its token and its Access
  // bypass, rather than needing a second set of both. A body with a projects
  // list is a push; anything else, including the scheduled job's empty POST,
  // is the mailbox sync it always was.
  let body = null;
  if (request.method === 'POST') {
    try { body = await request.json(); } catch { body = null; }
  }

  try {
    // The tracker's scheduled run collects kept time entries, then says which
    // ones it stored, so each one reaches the tracker exactly once.
    if (body && body.time === 'collect') {
      return json({ status: 'ok', entries: await collectable(d1Adapter(env.DB)) });
    }
    if (body && body.time === 'collected') {
      return json({ status: 'ok', collected: await markCollected(d1Adapter(env.DB), body.ids) });
    }
    // The tracker's morning run hands over its brief: HQ keeps it and alerts.
    if (body && body.brief) {
      return json({ status: 'ok', brief: await receiveMorningBrief(d1Adapter(env.DB), env, body.brief) });
    }
    if (body && Array.isArray(body.projects)) {
      return json({ status: 'ok', projects: await ingestProjects(d1Adapter(env.DB), body.projects) });
    }
    const db = d1Adapter(env.DB);
    // The daily follow-ups alert rides the same pinger: the first ping after
    // 7 AM local sends it. First, so a mailbox problem can't hold it up.
    let due;
    try { due = await alertFollowUps(db, env); } catch (e) { due = { sent: 0, error: e.message }; }
    const sync = await syncMailbox(db, env);
    // Time capture rides the same pinger. Its failures are reported, not thrown:
    // the mailbox sync above already happened and must not look failed.
    let time;
    try { time = await captureTime(db, env); } catch (e) { time = { ran: false, error: e.message }; }
    return json({ status: 'ok', sync, time, due });
  } catch (e) {
    console.error(body && Array.isArray(body.projects) ? 'hq projects push:' : 'hq mail sync:', e.message);
    return json({ status: 'error', message: e.message }, 400);
  }
}

export const onRequestPost = run;
export const onRequestGet = run;
