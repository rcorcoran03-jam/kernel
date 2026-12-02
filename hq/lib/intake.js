// A finished scan becomes a lead on the board. Without this HQ only holds
// leads typed in by hand, and "Brief to review" never fires.
//
// Idempotent on brief_id, which carries a unique index: a retried submission
// cannot produce a second card.

import { create } from './leads.js';
import { addNote } from './events.js';
import { attributeLead } from './track.js';

export async function leadFromScan(db, { id, input = {}, brief = {}, status = 'pending', visitor = null }) {
  const existing = await db.get('SELECT * FROM leads WHERE brief_id = ?', [id]);
  if (existing) return existing;

  const room = input.room === 'Other' ? (input.room_other || 'Something else') : input.room;
  const lead = await create(db, {
    name: input.name,
    business: brief.business || input.domain || input.website || null,
    email: input.email,
    website: input.website,
    location: input.location,
    source: 'scan',
    briefId: id,
    room, stuck: input.stuck, admire: input.admire,
    tools: input.tools, team: input.team, message: input.describe,
  }, 'scan');

  // create() sets 'pending' whenever a brief id is present; when the scan
  // showed the brief straight to the founder there is nothing to review.
  if (status !== 'pending') {
    await db.run('UPDATE leads SET brief_status = ? WHERE id = ?', [status === 'none' ? null : status, lead.id]);
  }
  // The scan posted from the same browser that was tracked, so its cookie is
  // the whole attribution story: no hidden field, no id in the page.
  if (visitor) await attributeLead(db, lead.id, visitor);
  return db.get('SELECT * FROM leads WHERE id = ?', [lead.id]);
}

// The approve-by-email link marks a brief sent. HQ's own Send brief button
// mints a tokenised link instead; this is the older path, kept because the
// notification email already in someone's inbox still points at it.
export async function markBriefSent(db, briefId, by = 'email link') {
  const lead = await db.get('SELECT id FROM leads WHERE brief_id = ?', [briefId]);
  if (!lead) return null;
  await db.run("UPDATE leads SET brief_status = 'sent' WHERE id = ?", [lead.id]);
  await addNote(db, { lead_id: lead.id, kind: 'system', text: `Brief sent to the founder (${by}).`, by });
  return lead.id;
}
