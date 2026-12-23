// The Gmail seam: the only part of the mail path that talks to Google.
//
// Flight Deck's transport pulls `format=raw` and parses MIME, because it also
// accepts mail delivered by a Cloudflare Email Worker and wants one code path
// for both. HQ only ever reads Gmail, so it takes the cheap path instead:
// history.list says what changed since the cursor, and format=metadata returns
// the handful of headers HQ stores. A quiet ten minutes costs one request.
//
// Everything is a function of its arguments with the fetcher injected, so the
// whole sync is checkable against asserted request shapes with no network.

export class MailNotConnected extends Error {
  constructor(message) { super(message); this.name = 'MailNotConnected'; this.code = 'not-connected'; }
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function gmailReader({ token, fetcher = fetch } = {}) {
  const call = async (path) => {
    const access = typeof token === 'function' ? await token() : token;
    if (!access) throw new MailNotConnected('This mailbox needs connecting before it can be read.');
    const response = await fetcher(GMAIL + path, {
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    });
    if (response.status === 401 || response.status === 403) {
      throw new MailNotConnected('Google refused the stored credentials for this mailbox.');
    }
    // 404 from history.list means the cursor is older than Gmail's history
    // window (roughly a week of changes). That is recoverable — reset the
    // cursor and carry on — so it is named rather than thrown as "500".
    if (response.status === 404) {
      const stale = new Error('The sync cursor is too old for Gmail to replay.');
      stale.code = 'cursor-expired';
      throw stale;
    }
    if (!response.ok) throw new Error(`Gmail ${path.split('?')[0]} answered ${response.status}.`);
    return await response.json();
  };

  return {
    name: 'gmail',
    async profile() { return call('/profile'); },

    async labelId(name) {
      const { labels = [] } = await call('/labels');
      const hit = labels.find((l) => l.name === name);
      if (!hit) throw new Error(`No Gmail label called "${name}". Create it, or change HQ_SYNC_LABEL.`);
      return hit.id;
    },

    // Mail that arrived, and mail somebody put the label on by hand later:
    // that second one is how a message the filter missed gets into HQ. Only
    // within the label when one is given, so HQ never sees the rest.
    async history({ startHistoryId, labelId, pageToken }) {
      const q = new URLSearchParams({ startHistoryId: String(startHistoryId), historyTypes: 'messageAdded' });
      if (labelId) { q.append('historyTypes', 'labelAdded'); q.set('labelId', labelId); }
      if (pageToken) q.set('pageToken', pageToken);
      return call(`/history?${q}`);
    },

    // A Gmail search, ids only. Used by time capture, which asks only for
    // sent mail to the people on a project and never lists the mailbox.
    async search(q, { pageToken, max = 100 } = {}) {
      const query = new URLSearchParams({ q, maxResults: String(max) });
      if (pageToken) query.set('pageToken', pageToken);
      return call(`/messages?${query}`);
    },

    async message(id) {
      const headers = ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID', 'In-Reply-To', 'References',
        'Auto-Submitted', 'Precedence', 'List-Id', 'List-Unsubscribe', 'Return-Path',
        'X-Autoreply', 'X-Autorespond', 'X-Failed-Recipients', 'Content-Type'];
      return call(`/messages/${encodeURIComponent(id)}?format=metadata`
        + headers.map((h) => `&metadataHeaders=${h}`).join(''));
    },

    // Headers and body text, for the scan. Attachments stay behind as ids.
    async full(id) { return call(`/messages/${encodeURIComponent(id)}?format=full`); },
  };
}

const address = (value = '') => {
  const match = String(value).match(/<([^>]+)>/);
  return (match ? match[1] : String(value)).trim().toLowerCase();
};

// Sending. The one call HQ makes that changes anything in the client's world,
// which is why it is the only place in this file that is not a GET.
//
// Gmail wants one RFC 5322 message, base64url encoded, in `raw`. Passing
// threadId keeps the reply in the same conversation the client is reading;
// Gmail refuses a threadId whose subject does not match, which is why the
// composer carries the subject forward rather than inventing one.
//
// A From address that is neither the authenticated mailbox nor a verified
// send-as alias on it is rejected at send time rather than at connect time,
// so a wrong sending identity looks like a working connection until the first
// message. The error is passed through rather than flattened.
export function gmailSender({ token, fetcher = fetch } = {}) {
  return {
    name: 'gmail',
    async send({ raw, threadId = null }) {
      const access = typeof token === 'function' ? await token() : token;
      if (!access) throw new MailNotConnected('This mailbox needs connecting before it can send.');
      const response = await fetcher(`${GMAIL}/messages/send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(threadId ? { raw, threadId } : { raw }),
      });
      if (response.status === 401 || response.status === 403) {
        throw new MailNotConnected('Google refused the stored credentials for this mailbox.');
      }
      if (!response.ok) {
        let detail = '';
        try { detail = (await response.json())?.error?.message || ''; } catch { /* body is not json */ }
        throw new Error(`Gmail refused the message (${response.status})${detail ? ': ' + detail : ''}.`);
      }
      const body = await response.json();
      return { id: body.id ?? null, threadId: body.threadId ?? null };
    },
  };
}

// Gmail's metadata shape into the one row HQ keeps. The body is never copied:
// Gmail holds the mail, HQ holds the id.
export function normalize(message) {
  const headers = {};
  for (const { name, value } of message.payload?.headers ?? []) headers[name.toLowerCase()] = value;
  const when = headers.date ? new Date(headers.date) : new Date(Number(message.internalDate ?? Date.now()));
  return {
    id: message.id,
    threadId: message.threadId,
    rfc822Id: headers['message-id'] ?? null,
    from: address(headers.from),
    to: String(headers.to ?? '').split(',').map(address).filter(Boolean),
    cc: String(headers.cc ?? '').split(',').map(address).filter(Boolean),
    subject: headers.subject ?? null,
    snippet: message.snippet ?? null,
    sentAt: (isNaN(when) ? new Date() : when).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    headers,
    labelIds: message.labelIds ?? [],
  };
}
