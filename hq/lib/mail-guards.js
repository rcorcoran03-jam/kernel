// Whether an inbound message counts as a human replying.
//
// `isAutomated` is lifted from the Flight Deck build (drafts/flight-deck/lib/
// mail-guards.js), where it decides whether a message may be answered
// automatically. HQ never auto-answers, so it is here for a different reason:
// an out-of-office or a newsletter must not be mistaken for a reply. If it
// were, a lead that has gone silent would look alive, and "going quiet" —
// the one number the board exists to show — would quietly start lying.

const clean = (value, max = 400) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const header = (headers, name) => clean(headers?.get?.(name) ?? headers?.[name] ?? headers?.[name?.toLowerCase?.()] ?? '', 400);

export function isAutomated(headers) {
  const autoSubmitted = header(headers, 'auto-submitted').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return 'auto-submitted';
  if (header(headers, 'x-autoreply') || header(headers, 'x-autorespond')) return 'auto-reply header';
  if (/^(bulk|list|junk)$/i.test(header(headers, 'precedence'))) return 'bulk precedence';
  if (header(headers, 'list-id') || header(headers, 'list-unsubscribe')) return 'mailing list';
  if (header(headers, 'x-failed-recipients')) return 'delivery failure';
  const returnPath = header(headers, 'return-path');
  if (returnPath && /^<?>?$/.test(returnPath)) return 'null return path';
  if (/multipart\/report/i.test(header(headers, 'content-type'))) return 'delivery report';
  if (/^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounce)/i.test(header(headers, 'from'))) {
    return 'no-reply sender';
  }
  return null;
}
