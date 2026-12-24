// Push alerts: the Web Push crypto, the subscription store, and the new-lead alert.
//   node hq/test/push.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { create } from '../lib/leads.js';
import { leadFromScan } from '../lib/intake.js';
import { generateVapidKeys, vapidAuthorization, encryptPayload, sendPush, checkEndpoint, topicFor,
         b64urlEncode, b64urlDecode } from '../lib/webpush.js';
import { alertNewLead, leadMessage, notifyAll, pushStatus } from '../lib/push.js';
import { pushoverForm, sendPushover, pushoverPriority, PUSHOVER_API } from '../lib/pushover.js';
import { receiveMorningBrief } from '../lib/reminders.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
function fresh() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  return { sqlite, db: nodeAdapter(sqlite) };
}
const enc = new TextEncoder();
const concat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let a = 0; for (const x of p) { o.set(x, a); a += x.length; } return o; };
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// The browser's side of RFC 8291, written out separately so the test is not
// just the code agreeing with itself.
async function fakeBrowser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    sub: (endpoint) => ({ endpoint, keys: { p256dh: b64urlEncode(pub), auth: b64urlEncode(auth) } }),
    async decrypt(body) {
      const salt = body.slice(0, 16);
      const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
      const idlen = body[20];
      const asPub = body.slice(21, 21 + idlen);
      const cipher = body.slice(21 + idlen);
      const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, pair.privateKey, 256));
      const prkKey = await hmac(auth, secret);
      const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), pub, asPub, new Uint8Array([1])));
      const prk = await hmac(salt, ikm);
      const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
      const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
      const key = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
      let end = plain.length - 1; while (end > 0 && plain[end] === 0) end--;
      return { rs, idlen, delimiter: plain[end], text: new TextDecoder().decode(plain.slice(0, end)) };
    },
  };
}

const APPLE = 'https://web.push.apple.com/QGuQyavXutnMH9g';
const GOOGLE = 'https://fcm.googleapis.com/fcm/send/abc123';

section('Keys · a fresh VAPID pair in the shapes browsers and the JWT want');
const keys = await generateVapidKeys();
eq(b64urlDecode(keys.publicKey).length, 65, 'public key is a 65-byte point');
eq(b64urlDecode(keys.publicKey)[0], 4, 'uncompressed');
eq(b64urlDecode(keys.privateKey).length, 32, 'private key is 32 bytes');

section('VAPID · the Authorization header signs and verifies');
{
  const nowMs = Date.UTC(2026, 11, 15, 12, 0, 0);
  const h = await vapidAuthorization(APPLE, { ...keys, subject: 'mailto:hello@kernel-collective.com', now: nowMs });
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  ok(!!m, 'header is "vapid t=…, k=…"');
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
  eq(claims.aud, 'https://web.push.apple.com', 'aud is the push service origin');
  eq(claims.exp - nowMs / 1000, 12 * 3600, 'expires in 12 hours (Apple refuses more than 24)');
  eq(claims.sub, 'mailto:hello@kernel-collective.com', 'sub is the contact');
  eq(m[4], keys.publicKey, 'k is the public key');
  const pub = await crypto.subtle.importKey('raw', b64urlDecode(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64urlDecode(m[3]), enc.encode(`${m[1]}.${m[2]}`)), 'signature verifies with the public key');
  let threw = false; try { await vapidAuthorization(APPLE, { ...keys, subject: 'hello@x.com' }); } catch { threw = true; }
  ok(threw, 'a subject without mailto: or https: is refused');
}

section('Encryption · aes128gcm decrypts on the browser side');
{
  const browser = await fakeBrowser();
  const body = await encryptPayload(browser.sub(APPLE), { title: 'New Lab scan', body: 'Señora Café · Ana' });
  const out = await browser.decrypt(body);
  eq(out.rs, 4096, 'record size 4096');
  eq(out.idlen, 65, 'keyid is the 65-byte server key');
  eq(out.delimiter, 2, 'last-record delimiter');
  eq(JSON.parse(out.text), { title: 'New Lab scan', body: 'Señora Café · Ana' }, 'payload round-trips, accents and all');
  const again = await encryptPayload(browser.sub(APPLE), 'x');
  ok(b64urlEncode(again.slice(0, 16)) !== b64urlEncode(body.slice(0, 16)), 'every message gets a fresh salt');
}

section('Endpoints · only real push services');
ok(checkEndpoint(APPLE), 'Apple');
ok(checkEndpoint(GOOGLE), 'Google');
ok(checkEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'), 'Mozilla');
ok(!checkEndpoint('http://web.push.apple.com/x'), 'not over http');
ok(!checkEndpoint('https://example.com/push'), 'not an arbitrary host');
ok(!checkEndpoint('https://push.apple.com.evil.example/x'), 'not a lookalike');

section('sendPush · headers, and what a 410 means');
{
  const browser = await fakeBrowser();
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return new Response('', { status: 201 }); };
  const r = await sendPush(browser.sub(APPLE), { title: 't' }, { ...keys, subject: 'mailto:a@b.co' }, { topic: 'lead-lead_abc!', fetcher });
  eq([r.ok, r.gone], [true, false], '201 is delivered');
  const h = calls[0].init.headers;
  eq([h['content-encoding'], h.ttl, h.urgency], ['aes128gcm', '86400', 'high'], 'encoding, TTL, urgency');
  ok(/^[A-Za-z0-9_-]{32}$/.test(h.topic), 'the topic is 32 url-safe base64 characters, as Apple requires');
  eq(await topicFor('lead-lead_abc!'), h.topic, 'the same tag always gives the same topic');
  for (const tag of ['brief', 'due', 'hq-test', 'x'.repeat(80)]) ok(/^[A-Za-z0-9_-]{32}$/.test(await topicFor(tag)), `"${tag.slice(0, 12)}" makes a valid topic`);
  eq(JSON.parse((await browser.decrypt(calls[0].init.body)).text), { title: 't' }, 'the body sent is the encrypted message');
  const gone = await sendPush(browser.sub(APPLE), {}, { ...keys, subject: 'mailto:a@b.co' }, { fetcher: async () => new Response('', { status: 410 }) });
  eq([gone.ok, gone.gone], [false, true], '410 means gone');
  const bad = await sendPush({ endpoint: 'https://example.com/x', keys: browser.sub(APPLE).keys }, {}, { ...keys, subject: 'mailto:a@b.co' }, { fetcher: async () => { throw new Error('should not fetch'); } });
  eq(bad.ok, false, 'an unknown host is never fetched');
}

const env = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: 'ryan@kernel-collective.example',
  VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, NOTIFY_EMAIL: 'hello@kernel-collective.example' };

section('Router · subscribe, status, test, unsubscribe');
{
  const { db } = fresh();
  const browser = await fakeBrowser();
  const st0 = await respond({ method: 'POST', body: { action: 'push-status' }, db, env });
  eq([st0.body.push.configured, st0.body.push.publicKey, st0.body.push.devices.length], [true, keys.publicKey, 0], 'configured, key handed out, no devices');
  const sub = await respond({ method: 'POST', body: { action: 'push-subscribe', subscription: browser.sub(APPLE), label: 'iPhone · Home Screen app' }, db, env });
  eq(sub.status, 200, 'subscribe works');
  eq([sub.body.device.label, sub.body.device.user], ['iPhone · Home Screen app', 'ryan@kernel-collective.example'], 'device remembers its label and who turned it on');
  await respond({ method: 'POST', body: { action: 'push-subscribe', subscription: browser.sub(APPLE), label: 'iPhone again' }, db, env });
  eq((await pushStatus(db, env)).devices.length, 1, 'subscribing twice is one row');
  const junk = await respond({ method: 'POST', body: { action: 'push-subscribe', subscription: { endpoint: 'https://example.com/x', keys: { p256dh: 'a', auth: 'b' } } }, db, env });
  eq(junk.status, 400, 'a non-push endpoint is refused');
  const seen = [];
  const test = await respond({ method: 'POST', body: { action: 'push-test', endpoint: APPLE }, db, env,
    fetchImpl: async (url, init) => { seen.push(url); return new Response('', { status: 201 }); } });
  eq([test.body.sent.sent, seen], [1, [APPLE]], 'test goes to that one device');
  ok(!!test.body.push.devices[0].lastOk, 'and records when it last worked');
  const off = await respond({ method: 'POST', body: { action: 'push-unsubscribe', endpoint: APPLE }, db, env });
  eq(off.body.push.devices.length, 0, 'unsubscribe removes it');
  const shut = await respond({ method: 'POST', body: { action: 'push-status' }, db, env: {} });
  eq(shut.status, 401, 'behind Access like the rest of HQ');
}

section('notifyAll · gone subscriptions go, failing ones are kept and counted');
{
  const { db } = fresh();
  const a = await fakeBrowser(), b = await fakeBrowser(), c = await fakeBrowser();
  for (const [x, ep] of [[a, APPLE], [b, GOOGLE], [c, 'https://web.push.apple.com/other']]) {
    await respond({ method: 'POST', body: { action: 'push-subscribe', subscription: x.sub(ep) }, db, env });
  }
  const out = await notifyAll(db, env, { title: 'x' }, { fetcher: async (url) =>
    new Response(url === GOOGLE ? 'NotRegistered' : url === APPLE ? '' : 'busy', { status: url === GOOGLE ? 410 : url === APPLE ? 201 : 503 }) });
  eq([out.sent, out.removed, out.failed], [1, 1, 1], 'one sent, one removed, one failed');
  const rows = (await pushStatus(db, env)).devices;
  eq(rows.length, 2, 'the 410 device is forgotten');
  const failing = rows.find((r) => r.endpoint.endsWith('/other'));
  eq([failing.failures, failing.lastError], [1, 'busy'], 'the 503 device is kept, with the error');
  eq(await notifyAll(db, {}, { title: 'x' }), { configured: false, sent: 0, removed: 0, failed: 0 }, 'no keys: a quiet no-op');
}

section('New lead alerts · what it says, and only once');
{
  const { db } = fresh();
  const browser = await fakeBrowser();
  await respond({ method: 'POST', body: { action: 'push-subscribe', subscription: browser.sub(APPLE) }, db, env });
  const lead = await leadFromScan(db, { id: 'brief-123', input: { name: 'Ana Ruiz', email: 'ana@x.example', website: 'https://casita.example', room: 'Planning' }, brief: { business: 'Mi Casita' } });
  const msg = leadMessage(lead);
  eq(msg.title, 'New Lab scan', 'title names the source');
  eq(msg.body, 'Mi Casita · Ana Ruiz\nWants room for: Planning', 'body is who, then what they want');
  eq(msg.url, `/hq/?lead=${lead.id}`, 'tapping opens the lead');
  const sent = [];
  const fetcher = async (url, init) => { sent.push(await browser.decrypt(init.body)); return new Response('', { status: 201 }); };
  const first = await alertNewLead(db, env, lead.id, { fetcher });
  eq(first.sent, 1, 'the first call alerts');
  eq(JSON.parse(sent[0].text).title, 'New Lab scan', 'and the phone decrypts the lead message');
  const second = await alertNewLead(db, env, lead.id, { fetcher });
  eq([second.sent, second.skipped, sent.length], [0, 'already alerted', 1], 'a retry does not alert twice');
  const ev = await db.get("SELECT kind FROM events WHERE source = 'push' AND lead_id = ? AND kind = 'alert.sent'", [lead.id]);
  eq(ev?.kind, 'alert.sent', 'the alert is on the lead\'s event log');
  const st = await pushStatus(db, env);
  eq([st.lastLeadAlert.who, st.lastLeadAlert.sent, st.lastLeadAlert.failed], ['Mi Casita', 1, 0], 'Setup can show how the last lead alert went');

  const inquiry = await create(db, { name: 'Sam', business: 'sam', source: 'core-inquiry' }, 'web');
  const im = leadMessage(await db.get('SELECT * FROM leads WHERE id = ?', [inquiry.id]));
  eq([im.title, im.body], ['New Suite inquiry', 'sam'], 'a name and business that match are said once');

  const quiet = fresh();
  const none = await alertNewLead(quiet.db, {}, lead.id);
  eq(none.configured, false, 'without keys nothing happens, and nothing is claimed');
}

section('Pushover · the form, the answer, and riding along with a lead alert');
{
  const po = { ...env, VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', PUSHOVER_TOKEN: ' atoken ', PUSHOVER_USER: 'ukey1, ukey2', SITE_URL: 'https://kernel-collective.com/' };
  const f = pushoverForm(po, { title: 'New Lab scan', body: 'Mi Casita', url: '/hq/?lead=l1', urlTitle: 'Open in HQ' }, { base: 'https://kernel-collective.com' });
  eq([f.get('token'), f.get('user'), f.get('priority')], ['atoken', 'ukey1,ukey2', '1'], 'trimmed token, users without spaces, high priority by default');
  eq([f.get('url'), f.get('url_title')], ['https://kernel-collective.com/hq/?lead=l1', 'Open in HQ'], 'the link is made absolute');
  const em = pushoverForm({ ...po, PUSHOVER_PRIORITY: '2' }, { body: 'x' });
  eq([em.get('priority'), em.get('retry'), em.get('expire')], ['2', '60', '1800'], 'emergency carries retry and expire');
  eq([pushoverPriority({ PUSHOVER_PRIORITY: '7' }), pushoverPriority({ PUSHOVER_PRIORITY: '0' })], [1, 0], 'a bad priority falls back to high');
  eq(await sendPushover({}, { body: 'x' }), { configured: false, sent: false }, 'no secrets: a quiet no-op');
  const bad = await sendPushover(po, { body: 'x' }, { fetcher: async () => new Response(JSON.stringify({ status: 0, errors: ['user identifier is invalid'] }), { status: 400 }) });
  eq([bad.sent, bad.error], [false, 'user identifier is invalid'], "Pushover's own reason comes back");

  const { db } = fresh();
  const lead = await leadFromScan(db, { id: 'brief-po', input: { name: 'Lu', email: 'lu@x.example', website: 'https://lu.example' }, brief: { business: 'Lu Studio' } });
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, form: new URLSearchParams(init.body) }); return new Response(JSON.stringify({ status: 1, request: 'r1' }), { status: 200 }); };
  const r = await alertNewLead(db, po, lead.id, { fetcher });
  eq([r.configured, r.pushover.sent, calls.length, calls[0].url], [true, true, 1, PUSHOVER_API], 'Pushover alone is enough to alert a lead');
  eq(calls[0].form.get('url'), `https://kernel-collective.com/hq/?lead=${lead.id}`, 'and its link opens the lead in HQ');
  const again = await alertNewLead(db, po, lead.id, { fetcher });
  eq([again.skipped, calls.length], ['already alerted', 1], 'and still only once');
  const t = await respond({ method: 'POST', body: { action: 'pushover-test' }, db, env: po, fetchImpl: fetcher });
  eq([t.body.sent.sent, t.body.push.pushover.configured], [true, true], 'Setup can send a test and sees it configured');
  const b = await receiveMorningBrief(db, po, { day: '2026-12-21', text: 'Gone cold: Parkway' }, { fetcher });
  eq([b.push.pushover.sent, calls.at(-1).form.get('url')], [true, 'https://kernel-collective.com/hq/?brief=2026-12-21'], 'the morning brief goes through Pushover too');
  const st = await pushStatus(db, po);
  eq([st.lastLeadAlert.who, st.lastLeadAlert.pushover], ['Lu Studio', 'sent'], 'the last lead alert is still reported, Pushover included');
  eq(st.lastAlert.ok, true, 'the newest alert of any kind went out, so the lamp is on');
  const down = async () => new Response(JSON.stringify({ status: 0, errors: ['user identifier is invalid'] }), { status: 400 });
  await receiveMorningBrief(db, po, { day: '2026-12-22', text: 'Gone cold: nobody' }, { fetcher: down });
  const bad2 = await pushStatus(db, po);
  eq([bad2.lastAlert.ok, bad2.lastAlert.why, bad2.lastLeadAlert.who], [false, 'user identifier is invalid', 'Lu Studio'], 'a brief nothing would take turns the lamp, and leaves the lead alert as it was');
  eq((await pushStatus(fresh().db, po)).lastAlert, null, 'nothing sent yet reads as nothing, not as a failure');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
