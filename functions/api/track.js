// POST /api/track   the visit beacon.
//
// Public, same-origin, and deliberately thin: a first-party id, the path, the
// referrer and the campaign tags. No IP is stored, no fingerprint, no
// third-party script. The response sets the cookie, so the page never sees or
// handles the id — which is also why a scan submission can be joined to a
// visit with no hidden form field.
//
// Thin adapter: the handler lives in hq/lib/router.js so the local server and
// the tests run the same code.
import { d1Adapter } from '../../hq/lib/db.js';
import { trackBeacon, COOKIE } from '../../hq/lib/router.js';

export async function onRequestPost({ request, env }) {
  const out = await trackBeacon({
    db: env.DB ? d1Adapter(env.DB) : null,
    env,
    text: await request.text(),
    cookie: request.headers.get('cookie') || '',
    origin: request.headers.get('origin'),
    country: request.headers.get('cf-ipcountry'),
    userAgent: request.headers.get('user-agent') || '',
  });
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (out.visitor) {
    headers.append('set-cookie',
      `${COOKIE}=${out.visitor}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
  }
  return new Response(null, { status: out.status, headers });
}

export function onRequest() {
  return new Response(null, { status: 405 });
}
