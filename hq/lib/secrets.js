// Copied from the North Ventures Flight Deck build (drafts/flight-deck/lib/).
// Copied rather than imported because drafts/ is gitignored and never reaches
// the deploy. If you fix something here, fix it there too.
//
// Encryption at rest for the only values Flight Deck has to keep rather than ask for: a mailbox's
// OAuth client secret and its refresh token.
//
// The shape of the problem is set by the Internal-app route. Each customer's mailbox is authorised
// by an app inside their own Workspace, so each one arrives with its own client secret, and a
// refresh token that stays valid until it is revoked. Those have to live somewhere, and the only
// somewhere available is D1.
//
// The rule this file exists to enforce: **with no key configured, nothing is stored at all.** Not
// stored in the clear, not stored "for now" — the write fails and says why. A credential written
// as plaintext would sit in a database, in its backups and in every export of them, and the moment
// to notice that is before the first one is written rather than after the tenth.
//
// AES-GCM, which is authenticated, so a tampered value fails to decrypt instead of decrypting to
// something else. The envelope carries its version, so a future scheme can be told apart from this
// one rather than guessed at.

const VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class SecretKeyMissing extends Error {
  constructor(message) { super(message); this.name = 'SecretKeyMissing'; this.code = 'no-secret-key'; }
}

const toBase64Url = bytes => {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = value => {
  const padded = String(value ?? '').replace(/-/g, '+').replace(/_/g, '/');
  const whole = padded + '='.repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(whole);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

// The key lives in the Worker's environment, never in the database it protects. Set it with
// `npx wrangler pages secret put MAIL_SECRET_KEY`; generate one with `generateKey()` below or
// `openssl rand -base64 32`.
export async function secretKey(env) {
  const raw = String(env?.MAIL_SECRET_KEY ?? '').trim();
  if (!raw) return null;
  let bytes;
  try { bytes = fromBase64Url(raw); }
  catch { throw new SecretKeyMissing('MAIL_SECRET_KEY is not valid base64.'); }
  if (bytes.length !== KEY_BYTES) {
    throw new SecretKeyMissing(`MAIL_SECRET_KEY must decode to ${KEY_BYTES} bytes; this one is ${bytes.length}.`);
  }
  return await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// Whether credentials can be stored at all. The integrations screen asks this before offering to
// connect anything, so the answer arrives as a sentence rather than as a failed save.
export async function secretsReady(env) {
  try { return Boolean(await secretKey(env)); }
  catch { return false; }
}

export async function encryptSecret(env, plaintext) {
  const value = String(plaintext ?? '');
  const key = await secretKey(env);
  if (!key) {
    throw new SecretKeyMissing(
      'No MAIL_SECRET_KEY is set for this deployment, so a credential cannot be stored. '
      + 'Set it before connecting a mailbox.');
  }
  if (!value) return '';
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value));
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`;
}

export async function decryptSecret(env, stored) {
  const text = String(stored ?? '');
  if (!text) return '';
  const parts = text.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) {
    throw new Error('That stored credential is not in a form this version can read.');
  }
  const key = await secretKey(env);
  if (!key) {
    throw new SecretKeyMissing('No MAIL_SECRET_KEY is set for this deployment, so stored credentials cannot be read.');
  }
  try {
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64Url(parts[1]) }, key, fromBase64Url(parts[2]));
    return new TextDecoder().decode(opened);
  } catch {
    // Deliberately says nothing about the value. Either the key is not the one it was sealed with
    // or the row has been altered, and both are the same answer to the caller: do not use this.
    throw new Error('A stored credential could not be read with the current key.');
  }
}

export const looksEncrypted = stored =>
  new RegExp(`^${VERSION}\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$`).test(String(stored ?? ''));

export const generateKey = () => toBase64Url(crypto.getRandomValues(new Uint8Array(KEY_BYTES)));
