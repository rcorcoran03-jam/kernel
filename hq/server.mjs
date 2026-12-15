// Local dev for the HQ API, plus the static site from ../deploy so the real
// board runs against it: http://localhost:8787/hq/
//
//   HQ_ALLOW_UNGUARDED=true HQ_DEV_USER=you@kernel-collective.com node hq/server.mjs
//
// Access is bypassed only when both of those are set. Never set them in production.

import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from './lib/db.js';
import { respond, briefPage, trackBeacon, COOKIE } from './lib/router.js';
import { deliverOutbox } from './lib/mail-outbox.js';
import { identify } from './lib/access.js';
import { finishConnect, syncMailbox } from './lib/mail-sync.js';
import { ingestProjects } from './lib/projects.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Read .dev.vars the way `wrangler pages dev` does, so local settings live in
// one gitignored file instead of being exported by hand every run. Anything
// already in the environment wins, so a one-off override on the command line
// still works.
(function readDevVars() {
  const file = join(ROOT, '.dev.vars');
  if (!existsSync(file)) return;
  let read = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || line.trim().startsWith('#')) continue;
    const key = m[1];
    let value = m[2].trim().replace(/\s+#.*$/, '');
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) { process.env[key] = value; read++; }
  }
  if (read) console.log(`read ${read} setting${read === 1 ? '' : 's'} from .dev.vars`);
})();
// Kept outside the repo by default: a dev database is not source, and some
// mounted filesystems can't give sqlite the locking it wants. Set HQ_DB to
// put it somewhere else.
const FILE = process.env.HQ_DB || join(tmpdir(), 'kernel-hq-dev.sqlite');
const isNew = !existsSync(FILE);
const sqlite = new DatabaseSync(FILE);
sqlite.exec('PRAGMA foreign_keys = ON');

// Apply whatever hasn't run yet, rather than only on first create: a dev
// database left over from before a new migration should heal itself instead
// of failing at the first query against the missing table.
sqlite.exec('CREATE TABLE IF NOT EXISTS _hq_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
const dir = join(ROOT, 'hq/migrations');
const done = new Set(sqlite.prepare('SELECT name FROM _hq_migrations').all().map((r) => r.name));
const exists = (name) =>
  !!sqlite.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(name);

// Apply whatever hasn't run yet, so a dev database left over from before a
// new migration heals itself instead of failing at the first query against
// the missing table.
//
// The probe below is only for a database that predates this tracker, and that
// is now decided once, here, rather than per migration. Asking "does this
// file's first object already exist?" of every migration quietly skipped any
// migration that recreates a view — 0010 begins by rebuilding v_attention,
// which 0008 had already created, so it was recorded as applied without its
// ALTERs ever running, and the board failed on a column that no migration had
// added. A silently skipped migration is worse than a loud failure.
const legacy = done.size === 0 && exists('leads');
const pending = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  if (done.has(f)) continue;
  const sql = readFileSync(join(dir, f), 'utf8');
  const first = (sql.match(/CREATE\s+(?:TABLE|VIEW)\s+(?:IF NOT EXISTS\s+)?([a-z_]+)/i) || [])[1];
  if (legacy && first && exists(first)) {
    // Pre-tracker database that already has this migration's work in it.
    sqlite.prepare('INSERT INTO _hq_migrations (name, applied_at) VALUES (?, ?)')
      .run(f, new Date().toISOString());
    continue;
  }
  sqlite.exec(sql);
  pending.push(f);
  sqlite.prepare('INSERT INTO _hq_migrations (name, applied_at) VALUES (?, ?)')
    .run(f, new Date().toISOString());
}

if (isNew) {
  for (const name of ['demo.sql', 'patterns.sql']) {
    const seed = join(ROOT, 'hq/seed', name);
    if (existsSync(seed)) sqlite.exec(readFileSync(seed, 'utf8'));
  }
  console.log(`created ${FILE} from migrations + seed`);
} else if (pending.length) {
  console.log(`applied ${pending.length} new migration(s) to ${FILE}: ${pending.join(', ')}`);
}
const db = nodeAdapter(sqlite);

// Stand-in for the SCAN_KV binding: briefs come from hq/seed/briefs/<id>.json
// so the public brief page can be opened in development. Production reads the
// real KV namespace and never touches this.
const BRIEFS = join(ROOT, 'hq/seed/briefs');
const env = {
  ...process.env,
  SCAN_KV: {
    get: async (key) => {
      const file = join(BRIEFS, key.replace(/^brief:/, '') + '.json');
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    },
  },
};

// Google's redirect lands on the board. Production has one board at /hq/;
// a checkout with a preview board gets sent there instead, so connecting a
// mailbox locally ends up somewhere that can show the result.
const BOARD = process.env.HQ_BOARD_PATH
  || (existsSync(join(ROOT, 'deploy/hq-v2/index.html')) ? '/hq-v2/' : '/hq/');

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };

createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (e) {
    console.error('request failed:', e.message);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'error', message: e.message }));
  }
}).listen(8787, () => {
  const guard = process.env.HQ_ALLOW_UNGUARDED === 'true' && process.env.HQ_DEV_USER;
  console.log(`Kernel HQ on http://localhost:8787${BOARD}  (access: ${guard ? 'bypassed for ' + process.env.HQ_DEV_USER : 'enforced — set HQ_ALLOW_UNGUARDED and HQ_DEV_USER'})`);
});

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/track' && req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const out = await trackBeacon({
      db, env, text: Buffer.concat(chunks).toString('utf8'),
      cookie: req.headers.cookie || '', origin: req.headers.origin ?? null,
      userAgent: req.headers['user-agent'] || '',
    });
    const headers = { 'cache-control': 'no-store' };
    if (out.visitor) headers['set-cookie'] = `${COOKIE}=${out.visitor}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
    res.writeHead(out.status, headers);
    return res.end();
  }
  if (url.pathname === '/api/brief') {
    const out = await briefPage({
      search: url.search, db, env,
      request: new Request('http://localhost' + req.url),
    });
    res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(out.body, null, 2));
  }
  // Mirrors functions/api/hq/oauth.js so the Google round trip can be tested
  // here. Google allows an http://localhost redirect URI for a Web client, so
  // register http://localhost:8787/api/hq/oauth alongside the real one.
  if (url.pathname === '/api/hq/oauth') {
    const request = new Request('http://localhost' + req.url);
    const who = await identify(request, env);
    const back = (params) => {
      res.writeHead(302, { location: `${BOARD}?${new URLSearchParams(params)}` });
      res.end();
    };
    if (!who.ok) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ status: 'error', reason: who.reason }));
    }
    const refused = url.searchParams.get('error');
    if (refused) return back({ mail: 'error', why: `Google refused the connection: ${refused}` });
    try {
      await finishConnect(db, env, {
        code: url.searchParams.get('code'),
        state: url.searchParams.get('state'),
        redirectUri: `http://localhost:8787/api/hq/oauth`,
      });
      return back({ mail: 'connected' });
    } catch (e) {
      console.error('hq mailbox connect:', e.message);
      return back({ mail: 'error', why: e.message });
    }
  }

  if (url.pathname === '/api/hq/sync' && req.method === 'POST') {
    const token = process.env.HQ_SYNC_TOKEN;
    const auth = req.headers.authorization || '';
    if (token && auth !== `Bearer ${token}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ status: 'error', message: 'Bad token.' }));
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body = null;
    if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = null; } }
    let out;
    try {
      out = body && Array.isArray(body.projects)
        ? { status: 'ok', projects: await ingestProjects(db, body.projects) }
        : { status: 'ok', sync: await syncMailbox(db, env) };
    }
    catch (e) { out = { status: 'error', message: e.message }; }
    res.writeHead(out.status === 'ok' ? 200 : 503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out, null, 2));
  }

  if (url.pathname === '/api/hq') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body = {};
    if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = {}; } }
    const out = await respond({
      method: req.method, search: url.search, body, db, env,
      request: new Request('http://localhost' + req.url, { method: req.method }),
    });
    res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out.body, null, 2));
    // Production does this from waitUntil after the response. Same here, so
    // an approved message that was waiting on a reconnected mailbox goes out
    // on the next board load rather than sitting there.
    if (req.method === 'GET') {
      deliverOutbox(db, env).catch((e) => console.error('outbox:', e.message));
    }
    return;
  }

  let p = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, 'deploy', p);
  if (!file.startsWith(join(ROOT, 'deploy')) || !existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
}
