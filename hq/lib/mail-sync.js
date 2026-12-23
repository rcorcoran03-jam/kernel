// The hello@ mailbox: connecting it, and pulling what has arrived since the
// cursor onto the right lead.
//
// Three rules this file exists to hold:
//  1. Nothing is stored in the clear. No MAIL_SECRET_KEY, no connect.
//  2. Ingest is idempotent on Gmail's own message id, so a sync that runs
//     twice — or two that overlap — converge on one row and one event.
//  3. Mail that matches nobody is left unassigned and shown as triage. A
//     thread guessed onto the wrong lead is worse than one nobody filed.

import { encryptSecret, decryptSecret, secretsReady, SecretKeyMissing } from './secrets.js';
import { authorizeUrl, exchangeCode, refreshAccessToken, SCOPES } from './google-oauth.js';
import { gmailReader, gmailSender, normalize, MailNotConnected } from './mail-transport.js';
import { isAutomated } from './mail-guards.js';
import { readBody, scanMail, bestScan, senderMemory, triageGroup } from './mail-scan.js';
import { recordEvent, addNote, newId, now } from './events.js';

const STATE_MINUTES = 15;

// A connected mailbox wins over an older broken one. Ordering by created_at
// alone meant a first failed attempt — a bad address, a missing API — kept
// being read as the mailbox forever, and the board reported its error no
// matter how cleanly the next attempt connected.
export async function mailbox(db) {
  return (await db.get(
    `SELECT * FROM mailboxes
     ORDER BY CASE status WHEN 'connected' THEN 0 WHEN 'needs_auth' THEN 1 ELSE 2 END,
              created_at
     LIMIT 1`)) ?? null;
}

const touch = (db, id, fields) => {
  const keys = Object.keys(fields);
  return db.run(
    `UPDATE mailboxes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    [...keys.map((k) => fields[k]), now(), id]);
};

// Never returns a credential, only whether one is held.
export async function mailStatus(db, env) {
  const box = await mailbox(db);
  const ready = await secretsReady(env);
  if (!box) {
    return { connected: false, status: 'none', secretsReady: ready,
             message: ready ? 'No mailbox is connected yet.' : 'Set MAIL_SECRET_KEY before connecting a mailbox.' };
  }
  return {
    connected: box.status === 'connected',
    status: box.status,
    address: box.address,
    label: box.label_name,
    hasRefreshToken: !!box.refresh_token,
    cursor: box.cursor,
    lastSyncAt: box.last_sync_at,
    lastError: box.last_error,
    secretsReady: ready,
    scopes: SCOPES,
  };
}

// Step one of the round trip. The client secret is encrypted before it is
// written, so a deployment with no key fails here rather than storing it.
export async function startConnect(db, env, { address, clientId, clientSecret, redirectUri, label }) {
  if (!address || !clientId || !clientSecret) {
    throw new Error('Connecting a mailbox needs its address, an OAuth client id and a client secret.');
  }
  if (!redirectUri) throw new Error('No redirect URI was given.');
  const sealedSecret = await encryptSecret(env, clientSecret);
  const state = newId('st') + newId('x');
  const existing = await db.get('SELECT * FROM mailboxes WHERE lower(address) = lower(?)', [address]);
  const labelName = label || env.HQ_SYNC_LABEL || 'Kernel/HQ';

  if (existing) {
    await touch(db, existing.id, {
      client_id: clientId, client_secret: sealedSecret, label_name: labelName,
      connect_state: state, connect_state_at: now(), last_error: null,
    });
  } else {
    await db.run(
      `INSERT INTO mailboxes (id, address, transport, client_id, client_secret, label_name, connect_state, connect_state_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [newId('mb'), address, 'gmail', clientId, sealedSecret, labelName, state, now()]);
  }
  return { url: authorizeUrl({ clientId, redirectUri, state, loginHint: address }), state };
}

// Step two. A mailbox is only 'connected' once there is a refresh token, a
// label id and a cursor — anything less and it would look connected and then
// quietly never sync.
export async function finishConnect(db, env, { code, state, redirectUri }, fetcher = fetch) {
  if (!state) throw new Error('That sign-in came back without its state.');
  const box = await db.get('SELECT * FROM mailboxes WHERE connect_state = ?', [state]);
  if (!box) throw new Error('That sign-in does not match a connection attempt. Start again from HQ.');
  const started = box.connect_state_at ? Date.parse(box.connect_state_at) : 0;
  if (!started || Date.now() - started > STATE_MINUTES * 60_000) {
    await touch(db, box.id, { connect_state: null, connect_state_at: null });
    throw new Error('That sign-in took too long. Start the connection again from HQ.');
  }

  const clientSecret = await decryptSecret(env, box.client_secret);
  const { refreshToken, scope } = await exchangeCode(
    { clientId: box.client_id, clientSecret, code, redirectUri }, fetcher);

  const sealedToken = await encryptSecret(env, refreshToken);
  const { accessToken } = await refreshAccessToken(
    { clientId: box.client_id, clientSecret, refreshToken }, fetcher);
  const reader = gmailReader({ token: accessToken, fetcher });

  let labelId = null;
  try {
    labelId = box.label_name ? await reader.labelId(box.label_name) : null;
  } catch (e) {
    // A missing label is a setup mistake worth naming, not a silent whole-inbox sync.
    await touch(db, box.id, { refresh_token: sealedToken, status: 'error', last_error: e.message,
                              connect_state: null, connect_state_at: null });
    throw e;
  }
  const profile = await reader.profile();

  await touch(db, box.id, {
    refresh_token: sealedToken,
    label_id: labelId,
    cursor: String(profile.historyId ?? ''),
    status: 'connected',
    last_error: null,
    connect_state: null,
    connect_state_at: null,
    address: profile.emailAddress || box.address,
  });
  await recordEvent(db, {
    kind: 'mailbox.connected', source: 'hq', source_key: `${box.id}:${now()}`,
    payload: { address: profile.emailAddress || box.address, label: box.label_name, scope },
  });
  return mailStatus(db, env);
}

export async function accessTokenFor(db, env, box, fetcher) {
  if (!box?.refresh_token) throw new MailNotConnected('This mailbox has no refresh token; connect it from HQ.');
  const clientSecret = await decryptSecret(env, box.client_secret);
  const refreshToken = await decryptSecret(env, box.refresh_token);
  const { accessToken } = await refreshAccessToken(
    { clientId: box.client_id, clientSecret, refreshToken }, fetcher);
  return accessToken;
}

async function personFor(db, email) {
  if (!email) return null;
  const found = await db.get('SELECT * FROM people WHERE lower(email) = lower(?)', [email]);
  if (found) return found;
  const domain = email.split('@')[1] || '';
  const org = await db.get('SELECT * FROM orgs WHERE lower(email_domain) = lower(?)', [domain]);
  const id = newId('per');
  await db.run('INSERT INTO people (id, org_id, email) VALUES (?,?,?)', [id, org?.id ?? null, email]);
  return db.get('SELECT * FROM people WHERE id = ?', [id]);
}

// Strongest signal first: the lead's own address, then the company's domain.
// Anything weaker than that is a guess, and a guess goes to triage.
async function leadFor(db, email, person) {
  if (!email) return null;
  const direct = await db.get(
    `SELECT * FROM leads WHERE lower(email) = lower(?) ORDER BY closed_at IS NOT NULL, created_at DESC LIMIT 1`,
    [email]);
  if (direct) return direct;
  if (person?.org_id) {
    const byOrg = await db.get(
      `SELECT * FROM leads WHERE org_id = ? AND closed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [person.org_id]);
    if (byOrg) return byOrg;
  }
  return null;
}

export async function ingest(db, messages, { selfAddresses = [], mailboxId = null } = {}) {
  const self = new Set(selfAddresses.filter(Boolean).map((a) => a.toLowerCase()));
  const result = { messages: 0, events: 0, threads: 0, skipped: 0, automated: 0, unassigned: 0 };

  for (const m of messages) {
    const already = await db.get('SELECT id FROM messages WHERE id = ?', [m.id]);
    const outbound = self.has((m.from || '').toLowerCase());
    const counterparty = outbound
      ? [...(m.to || []), ...(m.cc || [])].find((a) => !self.has(a)) || null
      : m.from;
    const automated = outbound ? null : isAutomated(m.headers);

    let thread = await db.get('SELECT * FROM threads WHERE id = ?', [m.threadId]);
    const person = await personFor(db, counterparty);

    if (!thread) {
      const lead = await leadFor(db, counterparty, person);
      await db.run(
        `INSERT INTO threads (id, lead_id, org_id, mailbox_id, subject, last_message_at)
         VALUES (?,?,?,?,?,?)`,
        [m.threadId, lead?.id ?? null, lead?.org_id ?? person?.org_id ?? null, mailboxId, m.subject, m.sentAt]);
      thread = await db.get('SELECT * FROM threads WHERE id = ?', [m.threadId]);
      result.threads++;
      if (!lead) result.unassigned++;
    } else if (!thread.last_message_at || m.sentAt > thread.last_message_at) {
      await db.run('UPDATE threads SET last_message_at = ? WHERE id = ?', [m.sentAt, m.threadId]);
    }

    if (already) { result.skipped++; continue; }

    await db.run(
      `INSERT INTO messages (id, thread_id, rfc822_id, direction, from_email, to_emails, subject, snippet, person_id, sent_at, automated, scan_code, scan_reason)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [m.id, m.threadId, m.rfc822Id, outbound ? 'out' : 'in', m.from,
       (m.to || []).join(', '), m.subject, m.snippet, person?.id ?? null, m.sentAt, automated,
       outbound ? null : m.scan?.code ?? null, outbound ? null : m.scan?.reason ?? null]);
    result.messages++;
    if (automated) result.automated++;

    const written = await recordEvent(db, {
      kind: outbound ? 'mail.sent' : 'mail.received',
      source: 'gmail', source_key: m.id,
      lead_id: thread.lead_id, org_id: thread.org_id, person_id: person?.id ?? null,
      occurred_at: m.sentAt,
      payload: { thread_id: m.threadId, subject: m.subject, ...(automated ? { automated } : {}) },
    });
    if (written) result.events++;

    // Mail on a lead's thread shows up in the drawer timeline, dated when it
    // was sent rather than when it was imported. Automated mail is left in the
    // event log only: an out-of-office in the timeline is noise, and counting
    // it as contact is the bug this whole distinction exists to avoid.
    if (thread.lead_id && !automated) {
      const subject = m.subject ? `"${m.subject}"` : '(no subject)';
      await addNote(db, {
        lead_id: thread.lead_id, kind: 'mail', by: 'gmail', at: m.sentAt,
        text: outbound ? `Sent to ${counterparty || 'them'}: ${subject}` : `Reply from ${m.from}: ${subject}`,
      });
    }
  }
  return result;
}

export async function syncMailbox(db, env, { fetcher = fetch, limit = 50 } = {}) {
  const box = await mailbox(db);
  if (!box) throw new Error('No mailbox is connected yet.');
  if (box.status === 'needs_auth') throw new MailNotConnected('This mailbox needs re-authorising.');

  let token;
  try {
    token = await accessTokenFor(db, env, box, fetcher);
  } catch (e) {
    const needsAuth = e instanceof MailNotConnected || /invalid_grant|refused/i.test(e.message);
    await touch(db, box.id, { status: needsAuth ? 'needs_auth' : 'error', last_error: e.message });
    throw e;
  }
  const reader = gmailReader({ token, fetcher });

  if (!box.cursor) {
    const profile = await reader.profile();
    await touch(db, box.id, { cursor: String(profile.historyId ?? ''), last_sync_at: now(), status: 'connected' });
    return { initialised: String(profile.historyId ?? ''), messages: 0, events: 0, threads: 0,
             skipped: 0, automated: 0, unassigned: 0 };
  }

  // Collect ids first, across pages, then fetch the ones HQ has never seen.
  // Capped, so a long silence cannot turn into a huge sync. Every history
  // entry carries its own id and a sync may start after any of them, so when
  // the cap is reached the cursor stops at the last entry taken and the next
  // sync carries on from there. Moving it to now would skip the rest for good.
  const ids = [];
  let cursor = box.cursor;
  let reached = '';
  let more = false;
  let pageToken;
  try {
    do {
      const page = await reader.history({ startHistoryId: box.cursor, labelId: box.label_id, pageToken });
      for (const entry of page.history ?? []) {
        const labelled = (entry.labelsAdded ?? [])
          .filter((added) => box.label_id && added.labelIds?.includes(box.label_id));
        const unseen = [];
        for (const added of [...(entry.messagesAdded ?? []), ...labelled]) {
          const id = added.message?.id;
          if (!id || ids.includes(id) || unseen.includes(id)) continue;
          if (!(await db.get('SELECT id FROM messages WHERE id = ?', [id]))) unseen.push(id);
        }
        // Taken whole or left whole: the cursor cannot point inside an entry.
        if (reached && unseen.length && ids.length + unseen.length > limit) { more = true; break; }
        ids.push(...unseen);
        if (entry.id) reached = String(entry.id);
      }
      if (page.historyId) cursor = String(page.historyId);
      pageToken = page.nextPageToken;
    } while (pageToken && !more);
    if (more) cursor = reached;
  } catch (e) {
    if (e.code === 'cursor-expired') {
      // Gmail keeps roughly a week of history. Older than that cannot be
      // replayed, so the cursor is reset to now and the gap is reported
      // rather than papered over.
      const profile = await reader.profile();
      await touch(db, box.id, { cursor: String(profile.historyId ?? ''), last_sync_at: now(),
                                status: 'connected', last_error: 'Sync cursor had expired; reset to now. Mail from the gap was not imported.' });
      return { cursorReset: true, messages: 0, events: 0, threads: 0, skipped: 0, automated: 0, unassigned: 0 };
    }
    const needsAuth = e instanceof MailNotConnected;
    await touch(db, box.id, { status: needsAuth ? 'needs_auth' : 'error', last_error: e.message });
    throw e;
  }

  const fresh = [];
  for (const id of ids) {
    let full;
    try { full = await reader.full(id); }
    catch (e) {
      // Deleted between arriving and being read. One missing message must not
      // stop every message after it.
      if (e.code === 'cursor-expired') continue;
      throw e;
    }
    // The body is read here, scanned, and let go. Only the verdict is stored.
    const m = normalize(full);
    m.scan = scanMail({ subject: m.subject ?? '', headers: m.headers, ...readBody(full.payload) });
    fresh.push(m);
  }

  const result = await ingest(db, fresh, {
    selfAddresses: [box.address, env.HQ_ACCOUNT, env.HQ_SEND_AS],
    mailboxId: box.id,
  });
  await touch(db, box.id, { cursor, last_sync_at: now(), status: 'connected', last_error: null });
  return { cursor, more, ...result };
}

// Called from the board's own GET, after the response, so the mailbox stays
// current without a scheduler. Pages has no cron trigger, so the choice is
// this or an outside pinger; both are supported and neither is required.
export async function syncIfStale(db, env, { fetcher = fetch, minutes = 10 } = {}) {
  const box = await mailbox(db);
  // `ran` rather than `skipped`: a real sync result already has a skipped
  // *count*, and one field meaning two things is how a falsy check lies.
  if (!box || box.status !== 'connected') return { ran: false, reason: 'not connected' };
  if (box.last_sync_at && Date.now() - Date.parse(box.last_sync_at) < minutes * 60_000) {
    return { ran: false, reason: 'recent' };
  }
  try {
    return { ran: true, ...(await syncMailbox(db, env, { fetcher })) };
  } catch (e) {
    // Swallowed on purpose: this runs after the board's response, and a
    // mailbox that cannot be reached must not take the board down with it.
    console.error('hq mail sync:', e.message);
    return { ran: false, reason: 'error', error: e.message };
  }
}

// What the outbox needs in order to send: a live access token wrapped in a
// sender, and the address to send as. Null when no mailbox is connected, so a
// delivery pass over an unconnected mailbox is a no-op rather than an error.
export async function senderFor(db, env, fetcher = fetch) {
  const box = await mailbox(db);
  if (!box || box.status !== 'connected' || !box.refresh_token) return null;
  const token = () => accessTokenFor(db, env, box, fetcher);
  return {
    send: gmailSender({ token, fetcher }).send,
    from: env.HQ_SEND_AS || box.address,
    fromName: env.HQ_SEND_NAME || 'Kernel Collective',
    nameFor: (email) => senderName(env, email),
    mailboxId: box.id,
  };
}

// Whose name goes on the From header. HQ_SEND_NAME is one value for the whole
// deployment, which is wrong the first time a second person approves a draft:
// Kate's reply would go out over Ryan's name. The outbox already records who
// approved each message, so the name can follow the person rather than the
// deployment.
//
// HQ_SEND_NAMES maps addresses to names, as
//   ryan@kernel-collective.com=Ryan Corcoran,kate@kernel-collective.com=Kate Corcoran
// and anyone not in it falls back to HQ_SEND_NAME, then to the business.
export function senderName(env, email) {
  const fallback = env?.HQ_SEND_NAME || 'Kernel Collective';
  const who = String(email || '').trim().toLowerCase();
  if (!who) return fallback;
  for (const pair of String(env?.HQ_SEND_NAMES || '').split(',')) {
    const at = pair.indexOf('=');
    if (at < 1) continue;
    if (pair.slice(0, at).trim().toLowerCase() === who) {
      const name = pair.slice(at + 1).trim();
      if (name) return name;
    }
  }
  return fallback;
}

export async function unassignedThreads(db) {
  // Who it is from is the whole of triage: a subject line alone is not enough
  // to decide which lead a thread belongs to.
  const threads = await db.all(`SELECT t.*,
                   (SELECT count(*) FROM messages m WHERE m.thread_id = t.id) AS messages,
                   (SELECT m.from_email FROM messages m WHERE m.thread_id = t.id AND m.direction = 'in'
                     ORDER BY m.sent_at DESC LIMIT 1) AS from_email,
                   (SELECT m.snippet FROM messages m WHERE m.thread_id = t.id AND m.direction = 'in'
                     ORDER BY m.sent_at DESC LIMIT 1) AS snippet
                 FROM threads t
                 WHERE t.lead_id IS NULL AND t.dismissed_at IS NULL
                 ORDER BY t.last_message_at DESC`);
  if (!threads.length) return threads;

  const scans = await db.all(
    `SELECT m.thread_id, m.scan_code, m.scan_reason FROM messages m JOIN threads t ON t.id = m.thread_id
     WHERE t.lead_id IS NULL AND t.dismissed_at IS NULL AND m.direction = 'in' AND m.scan_code IS NOT NULL
     ORDER BY m.sent_at`);
  // What was done with each sender's other threads: filed under a lead, or
  // judged not a lead. Counted each time, so it follows what was clicked.
  const history = new Map((await db.all(
    `SELECT lower(m.from_email) AS email,
            count(DISTINCT CASE WHEN t.lead_id IS NOT NULL THEN t.id END) AS filed,
            count(DISTINCT CASE WHEN t.lead_id IS NULL AND t.dismissed_at IS NOT NULL THEN t.id END) AS dismissed
     FROM messages m JOIN threads t ON t.id = m.thread_id
     WHERE m.direction = 'in' GROUP BY lower(m.from_email)`)).map((row) => [row.email, row]));

  return threads.map((t) => {
    const scan = bestScan(scans.filter((s) => s.thread_id === t.id));
    const memory = senderMemory(history.get(String(t.from_email ?? '').toLowerCase()));
    return { ...t, scan_code: scan?.scan_code ?? null, scan_reason: scan?.scan_reason ?? null,
             memory, group: triageGroup(scan?.scan_code, memory) };
  });
}

// Only the thread moves: its messages and events hang off it, so the lead's
// mail history and every derived number follow without rewriting an
// append-only row.
export async function assignThread(db, threadId, leadId) {
  const lead = await db.get('SELECT * FROM leads WHERE id = ?', [leadId]);
  if (!lead) throw new Error('That lead is no longer here.');
  const thread = await db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
  if (!thread) throw new Error('That thread is no longer here.');
  await db.run('UPDATE threads SET lead_id = ?, org_id = ? WHERE id = ?', [lead.id, lead.org_id, threadId]);
  return db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
}

// Triage's third answer. Not for declining a prospect — that is a lead at
// stage 'nofit', because the record of having said no is worth keeping. This
// is for mail that was never business: the thread stays in Gmail, and HQ
// stops asking about it.
export async function dismissThread(db, threadId, by) {
  const thread = await db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
  if (!thread) throw new Error('That thread is no longer here.');
  if (thread.lead_id) throw new Error('That thread belongs to a lead. Move it off the lead first.');
  if (thread.dismissed_at) return thread;
  await db.run('UPDATE threads SET dismissed_at = ?, dismissed_by = ? WHERE id = ?',
    [now(), by || null, threadId]);
  await recordEvent(db, { kind: 'thread.dismissed', source: 'hq', source_key: `dismiss:${threadId}`,
    payload: { by, subject: thread.subject } });
  return db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
}

// Dismissing is a judgement, and judgements get revised.
export async function restoreThread(db, threadId) {
  const thread = await db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
  if (!thread) throw new Error('That thread is no longer here.');
  await db.run('UPDATE threads SET dismissed_at = NULL, dismissed_by = NULL WHERE id = ?', [threadId]);
  return db.get('SELECT * FROM threads WHERE id = ?', [threadId]);
}

export async function dismissedThreads(db, { limit = 20 } = {}) {
  return db.all(
    `SELECT t.*,
       (SELECT m.from_email FROM messages m WHERE m.thread_id = t.id AND m.direction = 'in'
         ORDER BY m.sent_at DESC LIMIT 1) AS from_email
     FROM threads t WHERE t.dismissed_at IS NOT NULL
     ORDER BY t.dismissed_at DESC LIMIT ?`, [limit]);
}

export { MailNotConnected, SecretKeyMissing };
