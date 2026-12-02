// The pattern registry. Read-only through the API for now: the content is
// seeded from hq/seed/patterns.sql and edited there, because a registry that
// can be edited casually stops being a record of what is actually proven.

export async function patterns(db, { publicOnly = false } = {}) {
  const rows = await db.all(
    `SELECT * FROM v_patterns ${publicOnly ? "WHERE public = 1 AND status != 'retired'" : ''}
     ORDER BY status, name`);
  const uses = await db.all('SELECT * FROM pattern_uses ORDER BY build');
  return rows.map((p) => ({
    slug: p.slug, name: p.name, problem: p.problem, rule: p.rule,
    reachFor: p.reach_for, status: p.status, uses: uses
      .filter((u) => u.pattern_id === p.id)
      .map((u) => ({ build: u.build, detail: u.detail, reference: u.reference })),
  }));
}

// What a scoping draft wants: the patterns that bear on a kind of work, with a
// real prior implementation to name. Ranked by how many of the caller's words
// it answers, matched on five-character stems so "revising" finds "revision".
// No taxonomy, because the taxonomy would be one more thing to maintain.
export async function patternsFor(db, text = '', { limit = 5 } = {}) {
  const all = await patterns(db);
  const stems = [...new Set(String(text).toLowerCase().split(/[^a-z]+/)
    .filter((w) => w.length >= 5).map((w) => w.slice(0, 5)))];
  if (!stems.length) return all;

  const scored = all.map((p) => {
    const haystack = `${p.name} ${p.problem} ${p.rule} ${p.reachFor ?? ''}`.toLowerCase();
    return { pattern: p, score: stems.filter((stem) => haystack.includes(stem)).length };
  }).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score);

  return scored.length ? scored.slice(0, limit).map((hit) => hit.pattern) : all;
}
