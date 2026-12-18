// GET  /api/hq          board + stages
// GET  /api/hq?id=…     one lead, with its stored scan brief
// POST /api/hq          { action: create | update | note | send-brief | ai }
//
// Behind Cloudflare Access. The route table lives in hq/lib/router.js so the
// local server and the tests run the same code.
import { d1Adapter } from '../../hq/lib/db.js';
import { respond } from '../../hq/lib/router.js';
import { syncIfStale } from '../../hq/lib/mail-sync.js';
import { captureIfStale } from '../../hq/lib/time.js';
import { pullIfStale } from '../../hq/lib/demo-watch.js';
import { deliverOutbox } from '../../hq/lib/mail-outbox.js';

const reply = (out) => new Response(JSON.stringify(out.body), {
  status: out.status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function run(request, env, waitUntil) {
  let body = {};
  if (request.method !== 'GET') {
    try { body = await request.json(); } catch { body = {}; }
  }
  const url = new URL(request.url);
  const db = env.DB ? d1Adapter(env.DB) : null;

  // Pages has no scheduled handler, so the board load is what keeps the
  // mailbox current. It runs after the response, so it never slows HQ down,
  // and syncIfStale swallows its own errors: a mailbox that cannot be reached
  // must not take the board down with it.
  if (request.method === 'GET' && db && waitUntil) {
    waitUntil(syncIfStale(db, env, { minutes: Number(env.HQ_SYNC_MINUTES || 10) }));
    waitUntil(pullIfStale(db, env, { minutes: Number(env.HQ_LOGS_MINUTES || 30) }));
    waitUntil(captureIfStale(db, env, { minutes: Number(env.HQ_TIME_MINUTES || 60) }));
    // Anything a person approved that could not go at the time, usually
    // because the mailbox had dropped, goes now. Approving already tries once,
    // so this is the catch-up rather than the normal path.
    waitUntil(deliverOutbox(db, env).catch((e) => console.error('outbox:', e.message)));
  }

  return reply(await respond({
    method: request.method,
    search: url.search,
    body,
    db,
    env,
    request,
  }));
}

export const onRequestGet = ({ request, env, waitUntil }) => run(request, env, waitUntil);
export const onRequestPost = ({ request, env, waitUntil }) => run(request, env, waitUntil);
