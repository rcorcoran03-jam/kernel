export const newId = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
// Seconds, not milliseconds: the SQL defaults use strftime to the second, and
// mixing the two shapes breaks max() comparisons across columns.
export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

// Idempotent on (source, source_key): a replayed sync or a double-clicked
// button converges on one row.
export async function recordEvent(db, ev) {
  const { kind, source, source_key, lead_id = null, org_id = null,
          person_id = null, occurred_at = now(), payload = null } = ev;
  if (!kind || !source || !source_key) throw new Error('event needs kind, source and source_key');
  await db.run(
    `INSERT INTO events (id, kind, source, source_key, lead_id, org_id, person_id, occurred_at, payload_json)
     VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(source, source_key) DO NOTHING`,
    [newId('ev'), kind, source, source_key, lead_id, org_id, person_id, occurred_at,
     payload ? JSON.stringify(payload) : null]);
  return db.get('SELECT * FROM events WHERE source = ? AND source_key = ?', [source, source_key]);
}

export async function addNote(db, { lead_id, kind = 'note', text, by, at }) {
  const id = newId('n');
  await db.run('INSERT INTO notes (id, lead_id, kind, text, by, at) VALUES (?,?,?,?,?,?)',
    [id, lead_id, kind, text, by || null, at || now()]);
  return db.get('SELECT * FROM notes WHERE id = ?', [id]);
}
