// node:sqlite locally, D1 in production, behind one interface.
export function nodeAdapter(db) {
  return {
    async all(sql, p = []) { return db.prepare(sql).all(...p); },
    async get(sql, p = []) { return db.prepare(sql).get(...p); },
    async run(sql, p = []) { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes) }; },
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = stmts.map((s) => db.prepare(s.sql).run(...(s.params || []))); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
export function d1Adapter(D1) {
  return {
    async all(sql, p = []) { return (await D1.prepare(sql).bind(...p).all()).results; },
    async get(sql, p = []) { return await D1.prepare(sql).bind(...p).first(); },
    async run(sql, p = []) { const r = await D1.prepare(sql).bind(...p).run(); return { changes: r.meta?.changes ?? 0 }; },
    async batch(stmts) { return D1.batch(stmts.map((s) => D1.prepare(s.sql).bind(...(s.params || [])))); },
  };
}
