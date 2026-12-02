// Proposal money and the revision rule.
//
// `totals` mirrors score()/totals() in deploy/hq/index.html deliberately: the
// board needs the numbers live while you type, the board list needs them
// without loading every proposal. The scoring rule is the one piece of logic
// that exists in both places — change it here and there together.

import { newId, now, recordEvent } from './events.js';

const reading = (t) => (t.months && t.months[2] != null ? t.months[2] : (t.actual != null ? t.actual : null));

// Where a single number sits against the rule. Used for the month-3 score and
// for the pace shown at months 1 and 2 — one arithmetic, two questions.
export function levelAt(t, value) {
  if (value === null || value === undefined || t.baseline == null || t.target == null
      || t.target === t.baseline) return 'open';
  const progress = (value - t.baseline) / (t.target - t.baseline);
  return progress >= 1 ? 'met' : progress >= 0.5 ? 'half' : 'missed';
}

export function score(t) {
  if (t.kind === 'done') return { level: t.done ? 'met' : 'open', pay: t.done ? (t.amount || 0) : 0 };
  const level = levelAt(t, reading(t));
  if (level === 'met') return { level, pay: t.amount || 0 };
  if (level === 'half') return { level, pay: Math.round((t.amount || 0) / 2) };
  return { level, pay: 0 };
}

// Key order is not meaning: the board clones the stored body, but a comparison
// that depends on property order would fall over the first time it does not.
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, k) => { out[k] = stable(value[k]); return out; }, {});
  }
  return value === undefined ? null : value;
};

// Which of the differences between a signed proposal and an incoming save are
// measurements rather than terms.
//
// This is what stops the board's own Save button forking the agreement: typing
// a month-1 reading into an issued proposal used to open a v2 draft that
// differed from the version the client agreed to. Readings and the hand-off
// date are things that happen after signing; everything else is a revision.
// Returns null when anything else changed, which sends it down the normal
// revision path.
export function postSigningChanges(signed, incoming) {
  const before = JSON.parse(JSON.stringify(signed ?? {}));
  const after = JSON.parse(JSON.stringify(incoming ?? {}));
  const beforeTargets = Array.isArray(before.targets) ? before.targets : [];
  const afterTargets = Array.isArray(after.targets) ? after.targets : [];
  if (beforeTargets.length !== afterTargets.length) return null;

  const readings = [];
  afterTargets.forEach((t, position) => {
    const was = beforeTargets[position] ?? {};
    const months = Array.isArray(t.months) ? t.months : [];
    const had = Array.isArray(was.months) ? was.months : [];
    months.forEach((value, index) => {
      const previous = had[index] ?? null;
      const current = value === undefined || value === '' ? null : value;
      if (current !== null && current !== previous) {
        readings.push({ position, period: index + 1, value: Number(current) });
      }
    });
    if (t.kind === 'done' && !!t.done !== !!was.done) {
      readings.push({ position, period: 3, done: !!t.done });
    }
    // Neutralise what has been consumed, so the rest can be compared as terms.
    // Assigning undefined is not the same as the key being absent: a target
    // with no months key would otherwise compare as changed.
    for (const field of ['months', 'done', 'actual']) {
      if (field in was) t[field] = was[field]; else delete t[field];
    }
  });

  const handoff = (after.handoff || '') !== (before.handoff || '') ? (after.handoff || null) : undefined;
  after.handoff = before.handoff;

  if (JSON.stringify(stable(after)) !== JSON.stringify(stable(before))) return null;
  return { handoff, readings };
}

export function totals(P) {
  if (!P) return null;
  const targets = Array.isArray(P.targets) ? P.targets : [];
  const fixed = (P.lab || 0) + (P.credit ? 0 : (P.discovery || 0));
  const max = targets.reduce((a, t) => a + (t.amount || 0), 0);
  const earned = targets.reduce((a, t) => a + score(t).pay, 0);
  return { fixed, max, earned, ceiling: fixed + max };
}

async function latest(db, documentId, status) {
  return db.get(
    `SELECT * FROM document_versions WHERE document_id = ?${status ? ' AND status = ?' : ''}
     ORDER BY version DESC LIMIT 1`, status ? [documentId, status] : [documentId]);
}

export async function proposalFor(db, leadId) {
  const doc = await db.get("SELECT * FROM documents WHERE lead_id = ? AND kind = 'proposal'", [leadId]);
  if (!doc) return null;
  const version = await latest(db, doc.id);
  return version ? { document: doc, version, body: JSON.parse(version.body_json) } : null;
}

// The board posts the whole proposal object and knows nothing about versions.
// Saving writes the open draft; a proposal whose status leaves 'draft' is
// approved, which freezes it — the next save opens a fresh draft copied from
// it, so an issued proposal is never edited after the fact.
export async function saveProposal(db, leadId, P, user) {
  let doc = await db.get("SELECT * FROM documents WHERE lead_id = ? AND kind = 'proposal'", [leadId]);
  if (!doc) {
    const id = newId('doc');
    await db.run('INSERT INTO documents (id, lead_id, kind) VALUES (?,?,?)', [id, leadId, 'proposal']);
    doc = await db.get('SELECT * FROM documents WHERE id = ?', [id]);
  }
  const t = totals(P);
  const cents = Math.round(t.ceiling * 100);

  let draft = await latest(db, doc.id, 'draft');
  if (!draft) {
    const top = await latest(db, doc.id);
    const id = newId('dv');
    await db.run(
      `INSERT INTO document_versions (id, document_id, version, status, body_json, total_cents)
       VALUES (?,?,?,'draft',?,?)`,
      [id, doc.id, (top?.version || 0) + 1, JSON.stringify(P), cents]);
    draft = await db.get('SELECT * FROM document_versions WHERE id = ?', [id]);
  } else {
    await db.run('UPDATE document_versions SET body_json = ?, total_cents = ? WHERE id = ?',
      [JSON.stringify(P), cents, draft.id]);
  }

  if (P.status && P.status !== 'draft') {
    const prior = await latest(db, doc.id, 'approved');
    const stamps = [{
      sql: `UPDATE document_versions SET status = 'approved', approved_at = ?, approved_by = ? WHERE id = ?`,
      params: [now(), user || 'hq', draft.id],
    }];
    if (prior && prior.id !== draft.id) {
      stamps.push({ sql: `UPDATE document_versions SET status = 'superseded' WHERE id = ?`, params: [prior.id] });
    }
    await db.batch(stamps);
    await recordEvent(db, {
      kind: 'doc.issued', source: 'hq', source_key: `${draft.id}:issued`,
      lead_id: leadId,
      payload: { document_id: doc.id, kind: 'proposal', version: draft.version, status: P.status, total_cents: cents },
    });
  }
  return proposalFor(db, leadId);
}
