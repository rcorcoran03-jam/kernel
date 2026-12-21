// Web Push with no dependencies: VAPID (RFC 8292) and the aes128gcm payload
// encryption (RFC 8291, RFC 8188), on nothing but WebCrypto. It runs the same
// in a Cloudflare Worker, a Pages Function and Node 20+.
//
// Deliberately knows nothing about HQ, D1 or leads, so Studio Desk and client
// builds can copy this one file. The storage and the "who gets what" live in
// hq/lib/push.js.
//
//   const keys = await generateVapidKeys();     // once; keep privateKey secret
//   const res = await sendPush(subscription, { title, body, url }, {
//     publicKey, privateKey, subject: 'mailto:hello@example.com',
//   });
//   // res.gone === true means the browser unsubscribed: forget it.

const enc = new TextEncoder();

export function b64urlEncode(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text) {
  const s = String(text || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// A fresh VAPID key pair, both halves base64url: the public key is the 65-byte
// uncompressed point browsers want as applicationServerKey, the private key
// the 32-byte scalar.
export async function generateVapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { publicKey: b64urlEncode(raw), privateKey: jwk.d };
}

function vapidJwk(publicKey, privateKey) {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key should be 65 bytes, base64url.');
  if (b64urlDecode(privateKey).length !== 32) throw new Error('VAPID private key should be 32 bytes, base64url.');
  return { kty: 'EC', crv: 'P-256', x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)),
           d: String(privateKey).trim(), ext: true };
}

// The Authorization header for one push service. Apple refuses an exp more
// than a day out and a sub that is not mailto: or https:, so 12 hours it is.
export async function vapidAuthorization(endpoint, { publicKey, privateKey, subject, now = Date.now() }) {
  if (!/^(mailto:|https:)/.test(subject || '')) throw new Error('VAPID subject must be a mailto: or https: address.');
  const key = await crypto.subtle.importKey('jwk', vapidJwk(publicKey, privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64urlEncode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject,
  })));
  // WebCrypto's ECDSA signature is already the raw r||s that JWS wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64urlEncode(sig)}, k=${String(publicKey).trim()}`;
}

// RFC 8291: encrypt one message for one browser. `salt` and `serverKeys` are
// only passed in by tests; in use both are fresh for every message.
export async function encryptPayload(subscription, payload, { salt, serverKeys } = {}) {
  const uaPublic = b64urlDecode(subscription?.keys?.p256dh);
  const authSecret = b64urlDecode(subscription?.keys?.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('That subscription has no usable keys.');

  const as = serverKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));

  // HKDF by hand: every output here is a single block, so expand is one HMAC.
  const prkKey = await hmac(authSecret, ecdhSecret);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const s = salt || crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(s, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const plain = concat(enc.encode(text), new Uint8Array([2])); // 2 = last (and only) record
  const aes = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, plain));

  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(s, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

// Push services we will post to. The endpoint comes from a browser, so it is
// checked rather than fetched blindly; add a host here if a new browser
// shows up with one.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

export function checkEndpoint(endpoint) {
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
}

export async function topicFor(tag) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(tag))));
  return b64urlEncode(digest.slice(0, 24)); // 24 bytes -> 32 characters, no padding
}

// Payloads are capped near 4 KB by every push service; keep messages short.
export async function sendPush(subscription, payload, vapid, { ttl = 86400, urgency = 'high', topic, fetcher = fetch } = {}) {
  if (!checkEndpoint(subscription?.endpoint)) return { ok: false, status: 0, gone: true, error: 'not a push service address' };
  const body = await encryptPayload(subscription, payload);
  const headers = {
    authorization: await vapidAuthorization(subscription.endpoint, vapid),
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(ttl),
    urgency,
  };
  // A topic replaces an undelivered message with the same topic, so a phone
  // that was off gets the latest rather than a pile. Apple refuses anything
  // that isn't exactly well-formed url-safe base64 of at most 32 characters
  // (BadWebPushTopic: "brief" failed, being 5 characters), so the tag is
  // hashed into a fixed 32-character topic: same tag, same topic, always valid.
  if (topic) headers.topic = await topicFor(topic);
  const res = await fetcher(subscription.endpoint, { method: 'POST', headers, body });
  const ok = res.status >= 200 && res.status < 300;
  let error = null;
  if (!ok) { try { error = (await res.text()).slice(0, 300) || `HTTP ${res.status}`; } catch { error = `HTTP ${res.status}`; } }
  // 404 and 410 mean the subscription is gone for good: the person turned
  // alerts off, removed the app, or the browser rotated it.
  return { ok, status: res.status, gone: res.status === 404 || res.status === 410, error };
}
