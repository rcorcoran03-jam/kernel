// Scan briefs: the stored record, the tokenised link, and sending it.
//
// The brief is read on deploy/brief.html rather than pasted into an email.
// Two reasons: a 1,500-word brief reads badly as plain text, and a link tells
// you when it was opened — which is a pipeline signal the email never gives.

import { recordEvent, addNote, newId, now } from './events.js';

const DAYS = 30;   // matches the 30-day TTL the scan sets on the KV record

export async function readBrief(env, briefId) {
  if (!briefId || !env.SCAN_KV) return null;
  const raw = await env.SCAN_KV.get(`brief:${briefId}`);
  return raw ? JSON.parse(raw) : null;
}

const bytesToHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hashToken(token) {
  return bytesToHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

function mintToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function siteUrl(env) {
  if (env.SITE_URL) return env.SITE_URL.replace(/\/$/, '');
  const first = (env.ALLOWED_ORIGIN || '').split(',')[0].trim();
  return (first || 'https://kernel-collective.com').replace(/\/$/, '');
}

// Issuing a new link revokes the ones before it, so a forwarded old link
// stops working rather than quietly living on.
export async function issueLink(db, lead) {
  const token = mintToken();
  const expires = new Date(Date.now() + DAYS * 864e5).toISOString().replace(/\.\d{3}Z$/, 'Z');
  await db.run("UPDATE brief_links SET revoked_at = ? WHERE lead_id = ? AND revoked_at IS NULL", [now(), lead.id]);
  await db.run(
    'INSERT INTO brief_links (id, lead_id, brief_id, token_hash, expires_at) VALUES (?,?,?,?,?)',
    [newId('bl'), lead.id, lead.brief_id, await hashToken(token), expires]);
  return { token, expires };
}

// Returns the lead the token belongs to, or null. Expired and revoked links
// are indistinguishable from wrong ones to the caller, on purpose.
export async function verifyLink(db, briefId, token) {
  if (!briefId || !token) return null;
  const row = await db.get(
    `SELECT * FROM brief_links
     WHERE token_hash = ? AND brief_id = ? AND revoked_at IS NULL AND expires_at > ?`,
    [await hashToken(token), briefId, now()]);
  if (!row) return null;
  // Always null, never undefined: callers test it, and two shapes of "no"
  // is how a falsy check turns into a truthy bug later.
  return (await db.get('SELECT * FROM leads WHERE id = ?', [row.lead_id])) ?? null;
}

// One event per day, not per refresh: "opened on these days" is the signal,
// and a reload should not be able to flood the log.
export async function recordOpen(db, lead) {
  return recordEvent(db, {
    kind: 'brief.opened', source: 'brief-link',
    source_key: `${lead.brief_id}:opened:${now().slice(0, 10)}`,
    lead_id: lead.id, org_id: lead.org_id,
    payload: { brief_id: lead.brief_id },
  });
}

export async function sendBrief(env, db, leadId, user, fetchImpl = fetch) {
  const lead = await db.get('SELECT * FROM leads WHERE id = ?', [leadId]);
  if (!lead) throw new Error('That lead is no longer here.');
  if (!lead.email) throw new Error('Add an email address to this lead first.');
  if (lead.brief_status === 'sent') throw new Error('That brief has already gone out.');
  if (!lead.brief_id) throw new Error('This lead has no scan brief.');

  const record = await readBrief(env, lead.brief_id);
  if (!record || !record.brief) throw new Error('No stored brief for this lead. It may have expired after 30 days.');
  if (!env.RESEND_API_KEY || !env.FROM_EMAIL) throw new Error('Email is not configured on the site.');

  const { token, expires } = await issueLink(db, lead);
  const link = `${siteUrl(env)}/brief.html?id=${encodeURIComponent(lead.brief_id)}&t=${encodeURIComponent(token)}`;
  const first = (lead.name || '').trim().split(/\s+/)[0];
  const business = record.brief.business || lead.business || 'your business';

  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.FROM_EMAIL,
      to: [lead.email],
      reply_to: env.NOTIFY_EMAIL || undefined,
      subject: `Your Kernel Opportunity Brief: ${business}`,
      text: [
        first ? `${first},` : 'Hello,',
        '',
        `Your Opportunity Brief for ${business} is ready to read here:`,
        '',
        link,
        '',
        'It opens in the browser and prints to PDF if you want a copy. The link',
        `is yours alone and works for ${DAYS} days.`,
        '',
        'If anything in it looks wrong, reply to this email and tell us — that',
        'correction is usually the most useful part of the conversation.',
        '',
        'Kernel',
      ].join('\n'),
    }),
  });
  if (!res.ok) throw new Error(`The email service refused it (${res.status}).`);

  await db.run("UPDATE leads SET brief_status = 'sent' WHERE id = ?", [leadId]);
  await recordEvent(db, {
    kind: 'brief.sent', source: 'hq', source_key: `${lead.brief_id}:sent:${now()}`,
    lead_id: leadId, org_id: lead.org_id,
    payload: { to: lead.email, brief_id: lead.brief_id, expires, by: user },
  });
  await addNote(db, { lead_id: leadId, kind: 'brief', text: `Brief link sent to ${lead.email}.`, by: user });
  return { link, expires };
}
