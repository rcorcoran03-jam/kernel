// The board's own shapes. The list is sent with short keys because the front
// end was written that way; the drawer gets long ones.

import { newId, now, recordEvent, addNote } from './events.js';
import { totals, proposalFor } from './proposals.js';
import { applyProposal, scorecardFor } from './scorecard.js';
import { isTestLead } from './test-leads.js';

const FIELDS = ['name', 'business', 'email', 'website', 'phone', 'location'];
const INTAKE = ['room', 'stuck', 'admire', 'interested', 'operations', 'team', 'tools', 'filter', 'message'];
const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };

export async function stages(db) {
  const rows = await db.all('SELECT stage, label FROM stage_rank ORDER BY side, rank');
  return rows.map((r) => [r.stage, r.label]);
}

export async function board(db) {
  const [rows, props] = await Promise.all([
    db.all('SELECT * FROM v_lead_state ORDER BY updated_at DESC'),
    db.all(`SELECT d.lead_id, v.body_json FROM documents d
            JOIN document_versions v ON v.document_id = d.id
            WHERE d.kind = 'proposal'
              AND v.version = (SELECT max(version) FROM document_versions WHERE document_id = d.id)`),
  ]);
  const byLead = new Map(props.map((p) => [p.lead_id, parse(p.body_json, null)]));
  return rows.map((l) => {
    const money = byLead.has(l.id) ? totals(byLead.get(l.id)) : null;
    const card = {
      id: l.id, n: l.name || '', b: l.business || '', e: l.email || '',
      s: l.stage, f: l.furthest_stage, src: l.source,
      t: parse(l.tags_json, []), u: l.updated_at,
    };
    if (isTestLead({ ...l, tags: card.t })) card.x = 1;
    if (l.brief_status) card.bs = l.brief_status;
    if (l.next_step) card.nx = l.next_step;
    if (l.due_date) card.d = l.due_date;
    if (money) card.p = [money.fixed, money.ceiling, money.earned];
    return card;
  });
}

export async function detail(db, id) {
  const l = await db.get('SELECT * FROM v_lead_state WHERE id = ?', [id]);
  if (!l) return null;
  const [notes, prop, card] = await Promise.all([
    db.all('SELECT kind, text, by, at FROM notes WHERE lead_id = ? ORDER BY at', [id]),
    proposalFor(db, id),
    scorecardFor(db, id),
  ]);
  return {
    ...parse(l.intake_json, {}),
    id: l.id, name: l.name || '', business: l.business || '', email: l.email || '',
    website: l.website || '', phone: l.phone || '', location: l.location || '',
    source: l.source, stage: l.stage, furthest: l.furthest_stage,
    tags: parse(l.tags_json, []),
    test: isTestLead({ ...l, tags: parse(l.tags_json, []) }),
    notes: notes.map((n) => ({ at: n.at, by: n.by, kind: n.kind, text: n.text })),
    proposal: prop ? prop.body : null,
    proposalStatus: prop ? prop.version.status : null,
    scorecard: card,
    nextStep: { text: l.next_step || '', due: l.due_date || '' },
    createdAt: l.created_at, briefId: l.brief_id, briefStatus: l.brief_status,
    daysQuiet: l.days_quiet, awaitingReply: !!l.awaiting_reply,
  };
}

// A lead's company is matched by email domain where one is known, so the mail
// sync has something to attach a thread to later.
async function linkOrg(db, { email, business }) {
  const domain = (email || '').split('@')[1];
  if (!domain) return null;
  const generic = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'me.com'];
  let org = await db.get('SELECT * FROM orgs WHERE lower(email_domain) = lower(?)', [domain]);
  if (!org && !generic.includes(domain.toLowerCase()) && business) {
    const id = newId('org');
    await db.run('INSERT INTO orgs (id, name, kind, email_domain) VALUES (?,?,?,?)',
      [id, business, 'prospect', domain]);
    org = await db.get('SELECT * FROM orgs WHERE id = ?', [id]);
  }
  if (email && !await db.get('SELECT id FROM people WHERE lower(email) = lower(?)', [email])) {
    await db.run('INSERT INTO people (id, org_id, name, email) VALUES (?,?,?,?)',
      [newId('per'), org?.id ?? null, null, email]);
  }
  return org?.id ?? null;
}

export async function create(db, input = {}, user) {
  const lead = {};
  for (const f of FIELDS) lead[f] = (input[f] ?? '').toString().trim() || null;
  if (!lead.name && !lead.business) throw new Error('A lead needs a name or a business.');
  const source = ['scan', 'lab-inquiry', 'core-inquiry', 'contact', 'referral', 'manual']
    .includes(input.source) ? input.source : 'manual';
  const intake = {};
  for (const k of INTAKE) if (input[k]) intake[k] = String(input[k]);

  const id = newId('lead');
  const org_id = await linkOrg(db, lead);
  await db.run(
    `INSERT INTO leads (id, org_id, name, business, email, website, phone, location, source, stage, intake_json, brief_id, brief_status)
     VALUES (?,?,?,?,?,?,?,?,?,'new',?,?,?)`,
    [id, org_id, lead.name, lead.business, lead.email, lead.website, lead.phone, lead.location,
     source, Object.keys(intake).length ? JSON.stringify(intake) : null,
     input.briefId || null, input.briefId ? 'pending' : null]);

  await recordEvent(db, { kind: 'lead.created', source: 'hq', source_key: id, lead_id: id, org_id,
    payload: { source, by: user } });
  await addNote(db, { lead_id: id, kind: 'system',
    text: source === 'manual' ? 'Lead added by hand.' : `Lead arrived from ${source}.`, by: user });
  return detail(db, id);
}

export async function update(db, id, fields = {}, user) {
  const lead = await db.get('SELECT * FROM leads WHERE id = ?', [id]);
  if (!lead) throw new Error('That lead is no longer here.');

  const sets = [], params = [];
  const set = (col, val) => { sets.push(`${col} = ?`); params.push(val); };

  for (const f of FIELDS) {
    if (f in fields) set(f, (fields[f] ?? '').toString().trim() || null);
  }
  if ('tags' in fields && Array.isArray(fields.tags)) set('tags_json', JSON.stringify(fields.tags));
  if ('nextStep' in fields) {
    const ns = fields.nextStep || {};
    set('next_step', (ns.text ?? '').toString().trim() || null);
    const due = (ns.due ?? '').toString().trim();
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('A due date needs to look like 2026-12-01.');
    set('due_date', due || null);
  }

  let moved = null;
  if ('stage' in fields && fields.stage !== lead.stage) {
    const target = await db.get('SELECT * FROM stage_rank WHERE stage = ?', [fields.stage]);
    if (!target) throw new Error('That stage does not exist.');
    set('stage', target.stage);
    moved = target;
  }

  if (sets.length) {
    params.push(id);
    await db.run(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  if (moved) {
    const at = now();
    await recordEvent(db, {
      kind: 'stage.set', source: 'hq', source_key: `${id}:${moved.stage}:${at}`,
      lead_id: id, org_id: lead.org_id, occurred_at: at,
      payload: { stage: moved.stage, from: lead.stage, by: user },
    });
    await addNote(db, { lead_id: id, kind: 'stage', text: `Moved to ${moved.label}.`, by: user });
  }

  if ('proposal' in fields && fields.proposal) await applyProposal(db, id, fields.proposal, user);

  return detail(db, id);
}
