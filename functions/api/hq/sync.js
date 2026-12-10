// POST /api/hq/sync   pull the mailbox now.
// POST /api/hq/sync   { projects: [...] }  store the Claude tracker's project
//                     list instead (see hq/lib/projects.js).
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
    if (body && Array.isArray(body.projects)) {
      return json({ status: 'ok', projects: await ingestProjects(d1Adapter(env.DB), body.projects) });
    }
    return json({ status: 'ok', sync: await syncMailbox(d1Adapter(env.DB), env) });
  } catch (e) {
    console.error(body && Array.isArray(body.projects) ? 'hq projects push:' : 'hq mail sync:', e.message);
    return json({ status: 'error', message: e.message }, 400);
  }
}

export const onRequestPost = run;
export const onRequestGet = run;
