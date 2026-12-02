// GET /api/hq/oauth   the Google redirect lands here.
//
// Behind the same Access application as the rest of HQ: only Kernel connects
// Kernel's mailbox. Google's own error is passed through, because
// redirect_uri_mismatch and invalid_grant are the two that actually happen and
// both are unguessable from a generic failure message.
import { d1Adapter } from '../../../hq/lib/db.js';
import { identify } from '../../../hq/lib/access.js';
import { finishConnect } from '../../../hq/lib/mail-sync.js';

const back = (origin, params) =>
  Response.redirect(`${origin}/hq/?${new URLSearchParams(params)}`, 302);

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const who = await identify(request, env);
  if (!who.ok) {
    return new Response(JSON.stringify({ status: 'error', reason: who.reason }), {
      status: 401, headers: { 'content-type': 'application/json' },
    });
  }
  if (!env.DB) return back(url.origin, { mail: 'error', why: 'HQ is not connected to its database yet.' });

  const refused = url.searchParams.get('error');
  if (refused) return back(url.origin, { mail: 'error', why: `Google refused the connection: ${refused}` });

  try {
    await finishConnect(d1Adapter(env.DB), env, {
      code: url.searchParams.get('code'),
      state: url.searchParams.get('state'),
      redirectUri: `${url.origin}/api/hq/oauth`,
    });
    return back(url.origin, { mail: 'connected' });
  } catch (e) {
    console.error('hq mailbox connect:', e.message);
    return back(url.origin, { mail: 'error', why: e.message });
  }
}
