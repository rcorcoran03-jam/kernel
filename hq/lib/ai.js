// Call prep and a follow-up draft. Deterministic facts come from the record,
// Claude only reads and phrases, and nothing is sent — the output lands in the
// timeline as a note for a person to copy, edit and send themselves.

import { callClaude } from '../../scan/lib/claude.js';
import { addNote } from './events.js';
import { totals } from './proposals.js';

const PREFIX = { prep: 'Call prep', draft: 'Draft follow-up' };

const SYSTEM = `You help a two-person consultancy (Kernel) prepare for client conversations.
House voice: plain words, short sentences, no hype, no bullet-point soup, never "unlock" or "leverage".
You are given a lead record. Use only what is in it; if something is not there, say so plainly
rather than inventing it. Keep it under 250 words.`;

export async function assist(env, db, { lead, brief, task, prompt, user }, fetchImpl = fetch) {
  if (!PREFIX[task]) throw new Error('Unknown task.');
  const money = lead.proposal ? totals(lead.proposal) : null;
  const facts = {
    business: lead.business, contact: lead.name, stage: lead.stage, source: lead.source,
    next_step: lead.nextStep?.text || null, due: lead.nextStep?.due || null,
    days_since_contact: lead.daysQuiet, awaiting_our_reply: lead.awaitingReply,
    in_their_words: { room: lead.room, stuck: lead.stuck, admire: lead.admire },
    proposal: money ? { fixed: money.fixed, ceiling: money.ceiling, earned: money.earned } : null,
    recent_timeline: (lead.notes || []).slice(-8).map((n) => `${n.at.slice(0, 10)} ${n.kind}: ${n.text}`),
    top_opportunities: brief?.brief?.opportunities?.filter((o) => o.top).map((o) => o.title) || [],
  };
  const ask = task === 'prep'
    ? 'Write call prep: what to open with, two or three questions worth asking, and the one thing to settle on this call.'
    : 'Write a short follow-up email, ready to edit. No subject line, no signature.';

  const { text } = await callClaude({
    env,
    model: env.HQ_MODEL || env.SCAN_MODEL || 'claude-sonnet-5-5',
    system: SYSTEM,
    user: `${ask}\n${prompt ? `\nThe operator adds: ${prompt}\n` : ''}\nLead record:\n${JSON.stringify(facts, null, 2)}`,
    maxTokens: 1200,
    fetchImpl,
  });
  if (!text || !text.trim()) throw new Error('Claude returned nothing.');
  return addNote(db, { lead_id: lead.id, kind: 'ai', text: `${PREFIX[task]}:\n${text.trim()}`, by: user });
}
