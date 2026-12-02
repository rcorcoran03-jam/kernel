// The pattern registry, Demo Watch and the funnel.
//   node hq/test/insight.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { nodeAdapter } from '../lib/db.js';
import { respond } from '../lib/router.js';
import { patterns, patternsFor } from '../lib/patterns.js';
import { ingestAccessLogs, pullAccessLogs, pullIfStale, demoWatch, registerApp } from '../lib/demo-watch.js';
import { recordVisit, visitorFromCookie, newVisitor, buildFor, funnel, attributeLead, COOKIE } from '../lib/track.js';
import { leadFromScan } from '../lib/intake.js';

let pass = 0, fail = 0;
const ok = (c, label) => { if (c) { pass++; console.log(`  ok   ${label}`); } else { fail++; console.log(`  FAIL ${label}`); } };
const eq = (a, b, label) => ok(JSON.stringify(a) === JSON.stringify(b), `${label}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const section = (s) => console.log(`\n${s}`);
const threw = async (fn, match, label) => {
  try { await fn(); ok(false, `${label} (nothing was thrown)`); }
  catch (e) { ok(match.test(e.message), `${label}  (${e.message})`); }
};

const MIG = fileURLToPath(new URL('../migrations/', import.meta.url));
const SEED = fileURLToPath(new URL('../seed/', import.meta.url));
function fresh({ withPatterns = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIG).sort()) sqlite.exec(readFileSync(join(MIG, f), 'utf8'));
  if (withPatterns) sqlite.exec(readFileSync(join(SEED, 'patterns.sql'), 'utf8'));
  return { sqlite, db: nodeAdapter(sqlite) };
}
const USER = 'ryan@kernel-collective.example';
const ENV = { HQ_ALLOW_UNGUARDED: 'true', HQ_DEV_USER: USER, ACCESS_EMAILS: USER };
const at = (n) => new Date(Date.now() - n * 864e5).toISOString().replace(/\.\d{3}Z$/, 'Z');
const jsonRes = (data, status = 200) => new Response(JSON.stringify(data), { status });

// ----------------------------------------------------------------- patterns
section('Pattern registry');
{
  const { db } = fresh({ withPatterns: true });
  const all = await patterns(db);
  ok(all.length >= 14, `the registry loads (${all.length} patterns)`);
  ok(all.every((p) => p.uses.length > 0),
     'every pattern names at least one build that implements it');
  ok(all.every((p) => /^[a-z0-9-]+$/.test(p.slug)), 'slugs are all kebab-case');
  eq(new Set(all.map((p) => p.slug)).size, all.length, 'and unique');
  ok(all.every((p) => p.problem && p.rule), 'each one says what goes wrong and what the rule is');

  const revision = all.find((p) => p.slug === 'revision-rule');
  eq(revision.uses.map((u) => u.build).sort(), ['flight-deck', 'kernel-hq', 'roast-desk'],
     'the revision rule cites all three builds that use it');

  const scoping = await patternsFor(db, 'the client keeps revising the proposal after approving it');
  eq(scoping[0].slug, 'revision-rule', 'a scoping note ranks the pattern that fits it first');
  ok(scoping.length <= 5, `and returns a shortlist rather than the shelf (${scoping.length})`);
  const credential = await patternsFor(db, 'we have to hold their mailbox refresh token somewhere');
  ok(credential.slice(0, 2).some((p) => p.slug === 'no-plaintext-credentials'),
     'a different problem ranks a different pattern');
  eq((await patternsFor(db, '')).length, all.length, 'with nothing to match on it returns the whole registry');

  const body = (await respond({ method: 'POST', body: { action: 'patterns' }, db, env: ENV })).body;
  eq(body.status, 'ok', 'the registry is readable through the API');
  const pub = (await respond({ method: 'POST', body: { action: 'patterns', publicOnly: true }, db, env: ENV })).body;
  ok(pub.patterns.length > 0 && pub.patterns.length <= body.patterns.length,
     'and has a public subset for anything client-facing');
}

// --------------------------------------------------------------- demo watch
const logEntry = (over = {}) => ({
  action: 'login', allowed: true, app_domain: 'roast.kernel-collective.com',
  app_uid: 'app-roast', connection: 'onetimepin', created_at: at(2),
  ip_address: '203.0.113.5', ray_id: 'ray-1', user_email: 'tess@brasskettle.example', ...over,
});

function withLeads() {
  const { db, sqlite } = fresh();
  sqlite.exec(`INSERT INTO orgs (id, name, kind, email_domain) VALUES ('org_kettle','Brass Kettle','prospect','brasskettle.example')`);
  sqlite.exec(`INSERT INTO leads (id, org_id, name, business, email, source, stage, created_at)
               VALUES ('lead_kettle','org_kettle','Tess','Brass Kettle Roasting','tess@brasskettle.example','scan','call','${at(20)}')`);
  return { db, sqlite };
}

section('Demo Watch · who opened what');
{
  const { db } = withLeads();
  await registerApp(db, { appUid: 'app-roast', name: 'Roast Desk', buildSlug: 'roast-desk' });
  const out = await ingestAccessLogs(db, [logEntry(), logEntry({ created_at: at(1), ray_id: 'ray-2' })],
    { team: [USER] });
  eq([out.stored, out.matched], [2, 2], 'both authentications are stored and matched to the lead');

  const watch = await demoWatch(db);
  eq(watch.length, 1, 'Demo Watch shows one prospect and app pair');
  eq([watch[0].app, watch[0].business, watch[0].opens, watch[0].days],
     ['Roast Desk', 'Brass Kettle Roasting', 2, 2],
     'with the app name, the business, and days counted separately from opens');
  eq(watch[0].unfollowed, 1, 'and flags that nobody has followed up since');

  const notes = await db.all("SELECT kind, text, at FROM notes WHERE lead_id='lead_kettle' ORDER BY at");
  eq(notes.length, 2, 'the opens land in the drawer timeline, one per day');
  eq(notes[0].text, 'Opened Roast Desk.', 'named for the app');

  const replay = await ingestAccessLogs(db, [logEntry(), logEntry({ created_at: at(1), ray_id: 'ray-2' })], { team: [USER] });
  eq(replay.stored, 0, 'a re-pull of the same window stores nothing');
  eq((await db.get("SELECT count(*) c FROM notes WHERE lead_id='lead_kettle'")).c, 2, 'and writes no second note');
  eq((await db.get("SELECT count(*) c FROM events WHERE kind='demo.opened'")).c, 2, 'one event per day, still');

  // Two opens on one day are one day, which is all the logs can honestly say.
  await ingestAccessLogs(db, [logEntry({ created_at: at(1).replace(/T\d\d/, 'T19'), ray_id: 'ray-3' })], { team: [USER] });
  const again = (await demoWatch(db))[0];
  eq([again.opens, again.days], [3, 2], 'a second authentication the same day adds an open, not a day');
}

section('Demo Watch · what it refuses to count');
{
  const { db } = withLeads();
  await registerApp(db, { appUid: 'app-roast', name: 'Roast Desk' });
  await registerApp(db, { appUid: 'app-hq', name: 'Kernel HQ', internal: 1 });
  await ingestAccessLogs(db, [
    logEntry({ user_email: USER, ray_id: 'ray-us' }),
    logEntry({ app_uid: 'app-hq', user_email: 'tess@brasskettle.example', ray_id: 'ray-hq' }),
    logEntry({ allowed: false, user_email: 'stranger@example.com', ray_id: 'ray-no' }),
    logEntry({ user_email: 'ari@unknown.example', ray_id: 'ray-unknown' }),
  ], { team: [USER] });

  const watch = await demoWatch(db);
  const emails = watch.map((r) => r.email);
  ok(!emails.includes(USER), 'our own team looking at our own demo is not prospect interest');
  ok(!watch.some((r) => r.app === 'Kernel HQ'), 'opening HQ itself is not a demo view');
  ok(!emails.includes('stranger@example.com'), 'a refused login is not an open');
  ok(emails.includes('ari@unknown.example'), 'an unknown prospect is still shown');
  const unknown = watch.find((r) => r.email === 'ari@unknown.example');
  eq([unknown.lead_id, unknown.business, unknown.unfollowed], [null, null, null],
     'with no lead attached, and no follow-up claim either way');
  eq((await db.get("SELECT team FROM access_events WHERE ray_id='ray-us'")).team, 1,
     'the team row is kept, flagged, rather than dropped');
}

section('Demo Watch · followed up or not');
{
  const { db, sqlite } = withLeads();
  await registerApp(db, { appUid: 'app-roast', name: 'Roast Desk' });
  await ingestAccessLogs(db, [logEntry({ created_at: at(3) })], { team: [USER] });
  eq((await demoWatch(db))[0].unfollowed, 1, 'an open with no outbound mail since wants a follow-up');

  sqlite.exec(`INSERT INTO threads (id, lead_id, subject, last_message_at) VALUES ('t1','lead_kettle','Following up','${at(1)}')`);
  sqlite.exec(`INSERT INTO messages (id, thread_id, direction, from_email, subject, sent_at)
               VALUES ('m1','t1','out','hello@kernel-collective.com','Following up','${at(1)}')`);
  eq((await demoWatch(db))[0].unfollowed, 0, 'mail sent after the open clears it');
}

section('Demo Watch · pulling from Cloudflare');
{
  const { db } = withLeads();
  await threw(() => pullAccessLogs(db, ENV), /CF_ACCOUNT_ID/,
    'with no account id or token it says what is missing');
  eq((await pullIfStale(db, ENV)).reason, 'not configured', 'and the board load does not try');

  const env = { ...ENV, CF_ACCOUNT_ID: 'acct-1', CF_API_TOKEN: 'cf-token' };
  let asked = '';
  const api = async (url, init) => {
    asked = String(url);
    ok(init.headers.Authorization === 'Bearer cf-token', 'the token is sent as a bearer header');
    return jsonRes({ success: true, result: [logEntry()], errors: [] });
  };
  const out = await pullAccessLogs(db, env, { fetcher: api });
  eq([out.stored, out.matched], [1, 1], 'the pull stores what it finds');
  ok(asked.includes('/accounts/acct-1/access/logs/access_requests'), 'from the Access logs endpoint');
  ok(asked.includes('since=') && asked.includes('until='), 'over a bounded window');

  // The next pull overlaps on purpose: a duplicate is a no-op, a gap is silent.
  const second = await pullAccessLogs(db, env, { fetcher: api });
  const since = new Date(new URL(asked).searchParams.get('since'));
  ok(since < new Date(at(2)), 'the next window reaches back before the newest row it already has');
  eq(second.stored, 0, 'and stores nothing twice');

  await threw(() => pullAccessLogs(db, env, { fetcher: async () => jsonRes({}, 403) }),
    /Audit Logs/, 'a token without the right permission says which permission');
  await threw(() => pullAccessLogs(db, env, { fetcher: async () => jsonRes({ success: false, errors: [{ message: 'no' }] }) }),
    /no/, "and Cloudflare's own refusal is passed through");
  const broken = await pullIfStale(db, env, { fetcher: async () => { throw new Error('network down'); }, minutes: 0 });
  eq([broken.ran, broken.reason], [false, 'error'], 'a failed pull never takes the board down');
}

// -------------------------------------------------------------------- funnel
section('Funnel · visits');
{
  const { db } = fresh();
  eq(visitorFromCookie(`a=1; ${COOKIE}=v_abc123456789; b=2`), 'v_abc123456789', 'the cookie is read');
  eq(visitorFromCookie('nothing=here'), null, 'and absent when it is not there');
  ok(newVisitor().length >= 12, 'a new id is long enough');
  eq([buildFor('/work/roast-desk'), buildFor('/farm'), buildFor('/hq/'), buildFor('/about')],
     ['roast-desk', 'farm-of-dreams', null, null], 'paths map to builds, and HQ is never one');

  const v = newVisitor();
  eq((await recordVisit(db, { visitor: v, path: '/lab', utm: { source: 'linkedin', campaign: 'launch' } })).stored,
     true, 'a visit is stored');
  eq((await recordVisit(db, { visitor: v, path: '/lab' })).reason, 'recent',
     'a refresh within the window is not a second visit');
  eq((await recordVisit(db, { visitor: v, path: '/work/roast-desk' })).stored, true,
     'another page is');
  eq((await db.get("SELECT build_slug FROM visits WHERE path='/work/roast-desk'")).build_slug, 'roast-desk',
     'and is tagged with the build it belongs to');

  const bot = await recordVisit(db, { visitor: newVisitor(), path: '/lab', userAgent: 'GPTBot/1.0' });
  eq(bot.bot, 'user agent', 'a crawler is flagged');
  eq((await db.get('SELECT count(*) c FROM v_first_touch')).c, 1, 'and left out of first touch');

  const touch = await db.get('SELECT * FROM v_first_touch WHERE visitor = ?', [v]);
  eq([touch.source, touch.campaign, touch.landed_on], ['linkedin', 'launch', '/lab'],
     'first touch keeps where they came from and what they landed on');
  const direct = newVisitor();
  await recordVisit(db, { visitor: direct, path: '/' });
  eq((await db.get('SELECT source FROM v_first_touch WHERE visitor = ?', [direct])).source, 'direct',
     'no campaign and no referrer reads as direct');
  const referred = newVisitor();
  await recordVisit(db, { visitor: referred, path: '/', referrer: 'https://news.example/post' });
  eq((await db.get('SELECT source FROM v_first_touch WHERE visitor = ?', [referred])).source, 'referral',
     'a referrer with no campaign reads as referral');
}

section('Funnel · end to end, one visitor');
{
  const { db, sqlite } = fresh();
  const v = newVisitor();
  await recordVisit(db, { visitor: v, path: '/lab', utm: { source: 'linkedin', campaign: 'roasters' }, at: at(10) });
  await recordVisit(db, { visitor: v, path: '/work/roast-desk', at: at(10) });

  const lead = await leadFromScan(db, {
    id: 'scan-funnel', visitor: v,
    input: { name: 'Tess Avery', email: 'tess@brasskettle.example', website: 'brasskettle.example', stuck: 'x' },
    brief: { business: 'Brass Kettle Roasting' },
  });
  eq((await db.get('SELECT visitor FROM leads WHERE id = ?', [lead.id])).visitor, v,
     'the scan carries the cookie, so the lead knows where it came from');

  await db.run("UPDATE leads SET brief_status = 'sent' WHERE id = ?", [lead.id]);
  await registerApp(db, { appUid: 'app-roast', name: 'Roast Desk' });
  await ingestAccessLogs(db, [logEntry({ created_at: at(3) })], { team: [USER] });
  await db.run("UPDATE leads SET stage = 'signed' WHERE id = ?", [lead.id]);

  const rows = (await funnel(db)).bySource;
  const row = rows.find((r) => r.source === 'linkedin');
  eq([row.visitors, row.saw_a_build, row.leads, row.briefs_sent, row.opened_a_demo, row.signed],
     [1, 1, 1, 1, 1, 1], 'every step of the funnel counts the same person once');

  const other = newVisitor();
  await recordVisit(db, { visitor: other, path: '/lab', utm: { source: 'linkedin' } });
  const after = (await funnel(db)).bySource.find((r) => r.source === 'linkedin');
  eq([after.visitors, after.leads], [2, 1], 'a visitor who never became a lead widens the top only');

  const body = (await respond({ method: 'POST', body: { action: 'funnel' }, db, env: ENV })).body;
  eq(body.status, 'ok', 'the funnel is readable through the API');
  ok(body.funnel.recent.length > 0, 'with a day-by-day series beside it');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
