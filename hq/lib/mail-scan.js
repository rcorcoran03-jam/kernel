// The scan: what a message says, as opposed to where Gmail filed it.
//
// The Gmail label decides which mail HQ may read at all. This decides how the
// mail that got through is sorted in triage. It mirrors Flight Deck's Incoming
// email (lib/mail-guards.js and lib/sender-memory.js there), so an RFQ sent to
// hello@ is a rehearsal of the same RFQ sent to Dan, and it carries three
// deliberate differences being tried here first:
//   · mail from a mailing system that plainly asks for a quote is put under
//     'check', where Flight Deck folds it away with the newsletters;
//   · phone numbers and dates are not part numbers;
//   · a logo in a signature is not an attached parts list.
//
// Pure, and it never drops anything: every message lands in one of the groups.

import { isAutomated } from './mail-guards.js';

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const ASK = /\b(rfq|request for (?:a )?(?:quote|quotation|proposal)|quotation|quote|pricing|estimate|proposal|inquiry|enquiry|part number|p\/n)\b/i;
// The narrower test for mail a machine sent. Every newsletter says "pricing".
const FIRM_ASK = /\b(rfq|request for (?:a )?(?:quote|quotation|proposal))\b/i;
const REPLY_SUBJECT = /^\s*(re|aw|antw|sv|res|odp|vs)\s*:/i;
const FORWARD_SUBJECT = /^\s*(fwd?|wg|tr)\s*:/i;
const LIST_FILE = /\.(pdf|xlsx?|csv|docx?|txt)$/i;
// Bounces and out-of-offices are never an ask, whatever text they quote back.
const NEVER_ASK = new Set(['auto-submitted', 'auto-reply header', 'delivery failure', 'null return path', 'delivery report']);

// ---- reading the body out of Gmail's parsed form ----------------------------

function decode(data) {
  try {
    const binary = atob(String(data).replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch { return ''; }
}

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const fromHtml = (html) => html
  .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/t[dh]>/gi, '  ')
  .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);

// format=full leaves attachments behind as ids, so this never downloads one:
// it sees the file name and nothing else.
export function readBody(payload) {
  const plain = [], html = [], files = [];
  const walk = (part) => {
    if (!part) return;
    const type = String(part.mimeType ?? '').toLowerCase();
    if (part.filename) files.push(part.filename);
    else if (type === 'text/plain' && part.body?.data) plain.push(decode(part.body.data));
    else if (type === 'text/html' && part.body?.data) html.push(fromHtml(decode(part.body.data)));
    for (const child of part.parts ?? []) walk(child);
  };
  walk(payload);
  const text = plain.join('\n').trim() ? plain.join('\n') : html.join('\n');
  return { text: text.slice(0, 20000), files };
}

// A quoted reply and a signature are not this message. A forward is the
// exception: what it quotes is the whole point.
function ownWords(text, forwarded) {
  if (forwarded) return text;
  const lines = text.split(/\r?\n/);
  const stop = lines.findIndex((line) => /^\s*(--\s*$|__+\s*$|>)/.test(line)
    || /^\s*(On .{6,80}wrote:|From:\s|-{3,}\s*Original Message)/i.test(line));
  return (stop === -1 ? lines : lines.slice(0, stop)).join('\n');
}

// ---- part numbers -----------------------------------------------------------

const NOT_PART_TEXT = [
  /https?:\/\/\S+|www\.\S+/gi,
  /\S+@\S+/g,
  /(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\)\s?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\dA-Za-z-])/g,  // phone
  /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})\b/g,                 // date
];
const NOT_PARTS = new Set(['8130-3', '24/7']);
const LABELLED = /\b(?:p\/?n|part\s*(?:number|no\.?|#))\s*[:#]?\s*[A-Z0-9][A-Z0-9./-]{2,31}/i;
const CONTEXT = /\b(qty|quantity|each|overhauled|serviceable|as removed|new surplus|OH|SV|NE|NS|AR)\b|\b\d{1,5}\s*(?:x|ea|pcs?|off|of)\b/i;

// A part number needs company on its line: a quantity, a condition or a P/N
// label. Alone it is as likely to be an invoice number or a software name.
export function findPart(text) {
  for (const raw of String(text ?? '').split('\n')) {
    const line = NOT_PART_TEXT.reduce((out, pattern) => out.replace(pattern, ' '), raw).slice(0, 400);
    const labelled = LABELLED.test(line);
    const tokens = line.split(/[\s,;()[\]|]+/).map((t) => t.replace(/^[#:]+|[.:?!]+$/g, '').toUpperCase());
    const part = tokens.find((t) => t.length >= 4 && t.length <= 32 && !NOT_PARTS.has(t)
      && /^[A-Z0-9][A-Z0-9./-]*$/.test(t) && /\d/.test(t)
      && (labelled ? /\d{3}/.test(t) : /[A-Z./-]/.test(t) && /\d{2}/.test(t))
      && !/^\d+([.,]\d+)?$/.test(labelled ? '' : t) && !/^\d+(EA|PCS?|X)$/.test(t));
    if (!part) continue;
    const counted = tokens.some((t, i) => /^\d{1,4}$/.test(t) && (tokens[i + 1] === part || tokens[i - 1] === part));
    if (labelled || counted || CONTEXT.test(line)) return part;
  }
  return null;
}

// ---- the verdict ------------------------------------------------------------

export function scanMail({ subject = '', headers = {}, text = '', files = [] } = {}) {
  const forwarded = FORWARD_SUBJECT.test(subject);
  const words = ownWords(text, forwarded);
  const part = findPart(`${subject}\n${words}`);
  const said = ASK.exec(`${subject} ${clean(words, 4000)}`)?.[0];
  const file = files.find((name) => LIST_FILE.test(name));

  const automated = isAutomated(headers);
  if (automated) {
    const firm = !NEVER_ASK.has(automated) && (part || FIRM_ASK.test(`${subject} ${clean(words, 4000)}`));
    return firm
      ? { code: 'automated-ask', reason: `Sent by a mailing system (${automated}), but ${part ? `it names part ${part}` : 'it asks for a quote'}.` }
      : { code: 'automated', reason: `Looks machine-generated (${automated}).` };
  }
  if (headers['in-reply-to'] || (headers.references && !forwarded) || REPLY_SUBJECT.test(subject)) {
    return { code: 'reply', reason: 'A reply on an earlier conversation.' };
  }
  if (part) return { code: 'ask', reason: `Names part ${part}.` };
  if (said) return { code: 'ask', reason: `Says "${said.toLowerCase()}".` };
  if (file) return { code: 'ask', reason: `Has a file attached: ${clean(file, 80)}.` };
  return { code: 'no-sign', reason: 'Nothing in it reads as a request.' };
}

// ---- the group, with sender memory ------------------------------------------

export const DISMISSED_TO_FOLD = 2;
const RANK = { ask: 0, 'automated-ask': 1, reply: 2, 'no-sign': 3, automated: 4 };

// A thread is as interesting as its most interesting message, so a "thanks"
// after an RFQ does not demote it.
export const bestScan = (scans) => scans.filter((s) => s.scan_code)
  .sort((a, b) => (RANK[a.scan_code] ?? 9) - (RANK[b.scan_code] ?? 9))[0] ?? null;

export function senderMemory({ filed = 0, dismissed = 0 } = {}) {
  if (filed > 0) return 'known';
  return dismissed >= DISMISSED_TO_FOLD ? 'ignored' : null;
}

export function triageGroup(code, memory) {
  if (code === 'automated') return 'other';
  if (memory === 'ignored') return 'other';
  if (code === 'ask' || (memory === 'known' && code === 'no-sign')) return 'ask';
  return 'check';
}
