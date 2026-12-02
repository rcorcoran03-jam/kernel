// Building the message that goes out.
//
// Adapted from the North Ventures Flight Deck composer (drafts/flight-deck/
// lib/mail-compose.js). Copied rather than imported, like google-oauth.js and
// secrets.js, because drafts/ is gitignored and never reaches the deploy. If
// you fix something here, fix it there too.
//
// Trimmed on purpose. Flight Deck builds multipart messages with an HTML
// alternative and attachments because it sends quotes. HQ sends one person's
// words to one person: plain text, one part, no attachments. That removes the
// boundary generation and the MIME tree, which is most of the original.
//
// Two deliberate differences from the original:
//
//   * No `Auto-Submitted: auto-generated`. Flight Deck's acknowledgement is
//     machine mail and says so. An HQ message was written or approved by a
//     person before it was queued, and claiming otherwise would be a lie told
//     to the recipient's mail server.
//   * Threading is the whole point. A reply carries In-Reply-To and References
//     pointing at the message it answers, so the client sees one conversation
//     rather than a new email every time. Gmail additionally threads on its
//     own threadId, which the transport passes alongside.
//
// All string work and no network, so what HQ sends is checkable against a
// fixture rather than against a mailbox.

const clean = (value, max = 400) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const utf8 = (value) => new TextEncoder().encode(String(value ?? ''));
const ASCII_ONLY = /^[\x20-\x7E]*$/;

export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const base64url = (text) => toBase64(utf8(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// RFC 2047. A subject with an accent in it is encoded whole rather than
// sent as raw 8-bit, which some relays still mangle.
function headerValue(value) {
  const text = clean(value, 200);
  return ASCII_ONLY.test(text) ? text : `=?UTF-8?B?${toBase64(utf8(text))}?=`;
}

const QUOTABLE = /[()<>@,;:\\".\[\]]/;
export function formatAddress(address, name = '') {
  const email = clean(address, 320);
  const label = clean(name, 160);
  if (!label) return email;
  if (!ASCII_ONLY.test(label)) return `${headerValue(label)} <${email}>`;
  return QUOTABLE.test(label) ? `"${label.replace(/["\\]/g, '')}" <${email}>` : `${label} <${email}>`;
}

// One `Re:` and no more, however many the sender stacked up.
export function replySubject(subject) {
  const text = clean(subject, 200);
  if (!text) return 'Re: your message';
  return /^re\s*:/i.test(text) ? text.replace(/^(\s*re\s*:\s*)+/i, 'Re: ') : 'Re: ' + text;
}

const bracket = (id) => {
  const bare = clean(id, 300).replace(/^<|>$/g, '');
  return bare ? `<${bare}>` : '';
};

// The right-hand side is the sending domain, which is what receiving servers
// and spam filters expect to line up with the From address.
export function newMessageId(fromAddress, random = () => Math.random().toString(36).slice(2)) {
  const domain = clean(fromAddress, 320).split('@')[1] || 'localhost';
  return `${Date.now().toString(36)}.${random()}.hq@${domain}`;
}

// Base64 with a declared charset rather than quoted-printable: it costs about
// a third in size and buys exemption from every 8-bit and line-length rule in
// SMTP, which is the class of bug that shows up only on the one message with
// an accented name in it.
const encoded = (text) => toBase64(utf8(text)).replace(/(.{76})/g, '$1\r\n');

export function buildMessage({
  from, fromName = '', to, subject, text = '', inReplyTo = '', references = [],
  date = new Date(), messageId, random,
} = {}) {
  const sender = clean(from, 320);
  const recipients = (Array.isArray(to) ? to : [to]).map((v) => clean(v, 320)).filter(Boolean);
  if (!sender) throw new Error('A sending address is required.');
  if (!recipients.length) throw new Error('A recipient is required.');

  const body = String(text ?? '').trim();
  if (!body) throw new Error('An empty message is not worth sending.');

  const id = bracket(messageId ?? newMessageId(sender, random));
  const chain = [...references.map(bracket), bracket(inReplyTo)].filter(Boolean);
  const unique = [...new Set(chain)].slice(-10);   // enough to thread; headers are not an archive

  const headers = [
    `From: ${formatAddress(sender, fromName)}`,
    `To: ${recipients.join(', ')}`,
    `Subject: ${headerValue(subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: ${id}`,
    ...(bracket(inReplyTo) ? [`In-Reply-To: ${bracket(inReplyTo)}`] : []),
    ...(unique.length ? [`References: ${unique.join(' ')}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
  ];

  const raw = headers.join('\r\n') + '\r\n\r\n' + encoded(body);
  return {
    messageId: id.slice(1, -1),
    to: recipients,
    subject: clean(subject, 200),
    text: body,
    raw,
    gmailRaw: base64url(raw),   // what goes in the `raw` field of messages.send
  };
}
