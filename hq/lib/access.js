// Cloudflare Access, with the reasons the board already knows how to explain.
// Adapted from the Flight Deck helper, which returns only a boolean; the HQ
// front end renders a different message per reason, so this returns one.

function decode(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}
const json = (value) => JSON.parse(new TextDecoder().decode(decode(value)));
const deny = (reason, seen) => ({ ok: false, reason, seen });

export async function identify(request, env) {
  // Local development only: both variables must be set, and never in production.
  if (env.HQ_ALLOW_UNGUARDED === 'true' && env.HQ_DEV_USER) {
    return { ok: true, email: env.HQ_DEV_USER };
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ACCESS_EMAILS) return deny('not_configured');

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return deny('no_signin');

  let header, payload, signature, claims, kid;
  try {
    const parts = token.split('.');
    [header, payload, signature] = parts;
    if (!signature || parts.length !== 3) return deny('bad_token');
    const head = json(header);
    kid = head.kid;
    if (head.alg !== 'RS256' || !kid) return deny('bad_token');
    claims = json(payload);
  } catch { return deny('bad_token'); }

  const issuer = 'https://' + env.ACCESS_TEAM_DOMAIN;
  const now = Math.floor(Date.now() / 1000);
  const seen = typeof claims.email === 'string' ? claims.email : undefined;

  if (claims.iss !== issuer) return deny('wrong_app', seen);
  if (!Array.isArray(claims.aud) || !claims.aud.includes(env.ACCESS_AUD)) return deny('wrong_app', seen);
  if (typeof claims.exp !== 'number' || claims.exp <= now) return deny('expired', seen);
  if (claims.nbf && claims.nbf > now) return deny('bad_token', seen);

  try {
    const res = await fetch(issuer + '/cdn-cgi/access/certs', { cf: { cacheTtl: 300 } });
    if (!res.ok) return deny('bad_token', seen);
    const jwk = (await res.json()).keys.find((k) => k.kid === kid);
    if (!jwk) return deny('bad_token', seen);
    const key = await crypto.subtle.importKey('jwk', jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key,
      decode(signature), new TextEncoder().encode(header + '.' + payload));
    if (!valid) return deny('bad_token', seen);
  } catch { return deny('bad_token', seen); }

  // Signature first, allowlist second: a valid token for the wrong person is a
  // different answer from a token we cannot trust at all.
  const allowed = env.ACCESS_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!seen || !allowed.includes(seen.toLowerCase())) return deny('not_allowed', seen);
  return { ok: true, email: seen };
}
