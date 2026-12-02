// The scorecard: what the proposal promised, measured.
//
// The agreement is frozen at issue and the terms are copied here, so what is
// being measured can never drift from what was signed. Readings are
// append-only events against that copy.
//
// Scoring is NOT reimplemented here. It lives in proposals.js, which the board
// and the client-facing proposal page already agree with; a third copy is how
// three implementations of one rule start disagreeing.

import { newId, now, recordEvent, addNote } from './events.js';
import { score, levelAt, totals, proposalFor, saveProposal, postSigningChanges } from './proposals.js';

const asNumber = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export async function openScorecard(db, { leadId, documentId, versionId, body, user }) {
  const already = await db.get('SELECT * FROM scorecards WHERE document_version_id = ?', [versionId]);
  if (already) return already;

  const money = totals(body);
  const id = newId('sc');
  await db.run(
    `INSERT INTO scorecards (id, lead_id, document_id, document_version_id, handoff_date, review_days, fixed_cents, max_bonus_cents)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, leadId, documentId, versionId, body.handoff || null, Number(body.reviewDays) || 90,
     Math.round(money.fixed * 100), Math.round(money.max * 100)]);

  const targets = Array.isArray(body.targets) ? body.targets : [];
  for (const [position, t] of targets.entries()) {
    const targetId = newId('tg');
    await db.run(
      `INSERT INTO scorecard_targets (id, scorecard_id, position, label, short, unit, kind, baseline, target, amount_cents, source, plan)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [targetId, id, position, t.label ?? `Target ${position + 1}`, t.short ?? null, t.unit ?? null,
       t.kind === 'done' ? 'done' : 'number', asNumber(t.baseline), asNumber(t.target),
       Math.round((t.amount || 0) * 100), t.source ?? null, t.plan ?? null]);

    // Anything already typed in before issue is carried across rather than lost.
    const months = Array.isArray(t.months) ? t.months : [];
    for (const [index, value] of months.entries()) {
      if (value === null || value === undefined || value === '') continue;
      await db.run(
        'INSERT INTO readings (id, target_id, period, value, recorded_by, note) VALUES (?,?,?,?,?,?)',
        [newId('rd'), targetId, index + 1, Number(value), user || 'proposal', 'carried over at issue']);
    }
    if (t.kind === 'done' && t.done) {
      await db.run('INSERT INTO readings (id, target_id, period, done, recorded_by) VALUES (?,?,3,1,?)',
        [newId('rd'), targetId, user || 'proposal']);
    }
  }

  await recordEvent(db, {
    kind: 'scorecard.opened', source: 'hq', source_key: `${versionId}:scorecard`,
    lead_id: leadId,
    payload: { scorecard_id: id, targets: targets.length, fixed_cents: Math.round(money.fixed * 100) },
  });
  return db.get('SELECT * FROM scorecards WHERE id = ?', [id]);
}

// One target, in the shape proposals.js scores.
const asTarget = (row, readings) => ({
  kind: row.kind,
  baseline: row.baseline,
  target: row.target,
  amount: row.amount_cents / 100,
  unit: row.unit,
  done: !!readings.find((r) => r.period === 3 && r.done),
  months: [1, 2, 3].map((p) => {
    const hit = readings.find((r) => r.period === p);
    return hit && hit.value !== null && hit.value !== undefined ? hit.value : null;
  }),
});

export async function scorecardFor(db, leadId) {
  const card = await db.get(
    'SELECT * FROM scorecards WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1', [leadId]);
  if (!card) return null;

  const [targetRows, readingRows, due] = await Promise.all([
    db.all('SELECT * FROM scorecard_targets WHERE scorecard_id = ? ORDER BY position', [card.id]),
    db.all(`SELECT l.* FROM v_reading_latest l
            JOIN scorecard_targets t ON t.id = l.target_id WHERE t.scorecard_id = ?`, [card.id]),
    db.all('SELECT * FROM v_reading_due WHERE scorecard_id = ? ORDER BY period', [card.id]),
  ]);

  let earned = 0;
  const targets = targetRows.map((row) => {
    const mine = readingRows.filter((r) => r.target_id === row.id);
    const shaped = asTarget(row, mine);
    const result = score(shaped);
    const settled = row.kind === 'done'
      ? mine.some((r) => r.period === 3 && r.done !== null && r.done !== undefined)
      : shaped.months[2] !== null;
    earned += result.pay;
    const latest = shaped.months.filter((v) => v !== null).at(-1) ?? null;
    return {
      id: row.id, position: row.position, label: row.label, short: row.short,
      unit: row.unit, kind: row.kind, baseline: row.baseline, target: row.target,
      amount: row.amount_cents / 100, source: row.source, plan: row.plan,
      months: shaped.months, done: shaped.done,
      level: result.level, pay: result.pay,
      // Where it stands now, which is not the same as what it pays: month 1 and
      // 2 show pace, month 3 is the one that settles it.
      pace: row.kind === 'done'
        ? (shaped.done ? 'met' : (settled ? 'missed' : 'open'))
        : levelAt(shaped, latest),
      final: settled,
    };
  });

  return {
    id: card.id,
    leadId: card.lead_id,
    documentId: card.document_id,
    versionId: card.document_version_id,
    handoff: card.handoff_date,
    reviewDays: card.review_days,
    reviewOn: due[0]?.review_on ?? null,
    closedAt: card.closed_at,
    fixed: card.fixed_cents / 100,
    maxBonus: card.max_bonus_cents / 100,
    earned,
    targets,
    periods: due.map((d) => ({
      period: d.period, dueOn: d.due_on, recorded: d.recorded, of: d.targets,
      overdue: d.recorded < d.targets && d.due_on <= now().slice(0, 10),
    })),
  };
}

export async function setHandoff(db, { leadId, date, user }) {
  const card = await db.get(
    'SELECT * FROM scorecards WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1', [leadId]);
  if (!card) throw new Error('This lead has no issued proposal to measure.');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A hand-off date needs to look like 2026-12-01.');
  await db.run('UPDATE scorecards SET handoff_date = ? WHERE id = ?', [date || null, card.id]);
  if (date) {
    await recordEvent(db, {
      kind: 'scorecard.handoff', source: 'hq', source_key: `${card.id}:handoff:${date}`,
      lead_id: leadId, payload: { handoff: date, review_days: card.review_days },
    });
    await addNote(db, { lead_id: leadId, kind: 'system', by: user,
      text: `Hand-off set to ${date}. Readings due at 30, 60 and 90 days.` });
  }
  return scorecardFor(db, leadId);
}

export async function recordReading(db, { targetId, period, value, done, note, user }) {
  const target = await db.get('SELECT * FROM scorecard_targets WHERE id = ?', [targetId]);
  if (!target) throw new Error('That target is no longer here.');
  const p = Number(period);
  if (![1, 2, 3].includes(p)) throw new Error('A reading belongs to month 1, 2 or 3.');
  if (target.kind === 'done') {
    if (done === undefined || done === null) throw new Error('This target is done or not done, not a number.');
  } else if (asNumber(value) === null || Number.isNaN(Number(value))) {
    throw new Error('A reading needs a number.');
  }

  // An identical repeat is the same reading, not a correction.
  const last = await db.get(
    `SELECT * FROM v_reading_latest WHERE target_id = ? AND period = ?`, [targetId, p]);
  const sameNumber = target.kind !== 'done' && last && Number(last.value) === Number(value);
  const sameDone = target.kind === 'done' && last && !!last.done === !!done;
  if (sameNumber || sameDone) return { recorded: false, reason: 'unchanged' };

  await db.run(
    'INSERT INTO readings (id, target_id, period, value, done, note, recorded_by) VALUES (?,?,?,?,?,?,?)',
    [newId('rd'), targetId, p, target.kind === 'done' ? null : Number(value),
     target.kind === 'done' ? (done ? 1 : 0) : null, note ?? null, user ?? null]);

  const card = await db.get('SELECT * FROM scorecards WHERE id = ?', [target.scorecard_id]);
  await recordEvent(db, {
    kind: 'reading.recorded', source: 'hq',
    source_key: `${targetId}:${p}:${now()}`,
    lead_id: card.lead_id,
    payload: { target: target.short || target.label, period: p,
               value: target.kind === 'done' ? !!done : Number(value), corrected: !!last },
  });
  return { recorded: true, corrected: !!last };
}

// At the review, the score is the invoice. Drafted rather than issued: a
// person still approves it, like every other document here.
export async function invoiceReview(db, { leadId, user }) {
  const card = await scorecardFor(db, leadId);
  if (!card) throw new Error('This lead has no scorecard.');
  if (card.closedAt) throw new Error('This review has already been scored.');
  const unsettled = card.targets.filter((t) => !t.final);
  if (unsettled.length) {
    throw new Error(unsettled.length === 1
      ? 'One target still has no month-3 reading.'
      : `${unsettled.length} targets still have no month-3 reading.`);
  }

  const lines = card.targets.map((t) => ({
    label: `${t.short || t.label} — ${t.level === 'met' ? 'met' : t.level === 'half' ? 'halfway' : 'not reached'}`,
    amount_cents: Math.round(t.pay * 100),
  }));
  const docId = newId('doc'), verId = newId('dv');
  await db.batch([
    { sql: 'INSERT INTO documents (id, lead_id, kind, reference) VALUES (?,?,?,?)',
      params: [docId, leadId, 'invoice', null] },
    { sql: `INSERT INTO document_versions (id, document_id, version, status, body_json, total_cents)
            VALUES (?,?,1,'draft',?,?)`,
      params: [verId, docId, JSON.stringify({
        for: 'Teach one bonus, month-3 review', scorecard_id: card.id,
        review_on: card.reviewOn, lines,
      }), Math.round(card.earned * 100)] },
  ]);
  await db.run('UPDATE scorecards SET closed_at = ? WHERE id = ?', [now(), card.id]);
  await recordEvent(db, {
    kind: 'scorecard.scored', source: 'hq', source_key: `${card.id}:scored`,
    lead_id: leadId,
    payload: { earned_cents: Math.round(card.earned * 100), max_bonus_cents: Math.round(card.maxBonus * 100),
               document_id: docId },
  });
  await addNote(db, { lead_id: leadId, kind: 'system', by: user,
    text: `Month-3 review scored: $${card.earned.toLocaleString('en-US')} of $${card.maxBonus.toLocaleString('en-US')} earned. Invoice drafted.` });
  return { scorecard: await scorecardFor(db, leadId), document_id: docId };
}

export async function readingsDue(db) {
  return db.all(`SELECT d.*, l.business, l.name FROM v_reading_due d JOIN leads l ON l.id = d.lead_id
                 WHERE d.due_on <= date('now') AND d.recorded < d.targets ORDER BY d.due_on`);
}

// The one entry point the board's Save button goes through.
//
// An issued proposal is the agreement. A save that only carries measurements
// or a hand-off date is routed here instead of opening a revision, so the
// existing proposal editor becomes the reading panel and the signed version
// is never touched. Anything that changes a term still goes down the normal
// revision path.
export async function applyProposal(db, leadId, incoming, user) {
  const current = await proposalFor(db, leadId);

  if (current) {
    const approved = await db.get(
      `SELECT * FROM document_versions WHERE document_id = ? AND status = 'approved'
       ORDER BY version DESC LIMIT 1`, [current.document.id]);
    if (approved) {
      const changes = postSigningChanges(current.body, incoming);
      if (changes) {
        let card = await scorecardFor(db, leadId);
        if (!card) {
          await openScorecard(db, {
            leadId, documentId: current.document.id, versionId: approved.id,
            body: JSON.parse(approved.body_json), user,
          });
          card = await scorecardFor(db, leadId);
        }
        if (changes.handoff !== undefined) await setHandoff(db, { leadId, date: changes.handoff, user });
        let recorded = 0;
        for (const r of changes.readings) {
          const target = card.targets.find((t) => t.position === r.position);
          if (!target) continue;
          const out = await recordReading(db, {
            targetId: target.id, period: r.period, value: r.value, done: r.done, user,
          });
          if (out.recorded) recorded++;
        }
        return { routed: 'scorecard', recorded, scorecard: await scorecardFor(db, leadId) };
      }
    }
  }

  const saved = await saveProposal(db, leadId, incoming, user);
  if (saved?.version?.status === 'approved') {
    await openScorecard(db, {
      leadId, documentId: saved.document.id, versionId: saved.version.id, body: saved.body, user,
    });
  }
  return { routed: 'document', proposal: saved, scorecard: await scorecardFor(db, leadId) };
}
