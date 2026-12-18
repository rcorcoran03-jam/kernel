// Offline tests: no API key or network needed. Claude's replies are mocked.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInput, normalizeBrief } from "../lib/validate.js";
import { runScan } from "../lib/pipeline.js";
import { parseJson, upstreamError, checkClaude } from "../lib/claude.js";
import { onRequestPost } from "../../functions/api/scan.js";
import { onRequestPost as stepPost } from "../../functions/api/scan-step.js";
import { onRequestGet as briefGet } from "../../functions/api/brief.js";
import { onRequestGet as approveGet, onRequestPost as approvePost } from "../../functions/api/brief-approve.js";
import { briefEmailHtml } from "../lib/notify.js";
import { onRequestPost as inquiryPost } from "../../functions/api/inquiry.js";
import { verifyTurnstile, checkTurnstile } from "../lib/guard.js";

const SITE = {
  business_name: "Test Studio", summary: "A pottery studio offering classes.", tools_seen: [{ name: "Squarespace", role: "site", url: "https://teststudio.com/" }],
  pages: [{ url: "https://teststudio.com/", title: "Home", loaded: true }],
  observations: [{ id: "s1", text: "Contact page lists email and Instagram.", url: "https://teststudio.com/contact" }],
  gaps: [], limits: [],
};
const PEERS = { peers: [{ name: "Peer Clay", url: "https://peerclay.com", origin: "named_by_founder", why_comparable: "Same classes.", practices: [{ id: "p1", text: "Offers a class finder quiz.", url: "https://peerclay.com/classes" }] }], not_found: [], limits: [] };
const DRAFT = {
  business: "Test Studio", summary: "Inquiries are scattered.", notes: "",
  opportunities: [
    { id: "intake", top: true, category: "Programs & Workflows", title: "One intake path for inquiries — email and DMs", why: "Inquiries get lost.", prompted: [["site", "Two contact routes."], ["told", "Questions get lost."]], build: "A single form.", experiment: "Two weeks, one form.", complexity: [1, "Existing tools."], value: [3, "Every customer."], tools: [["Squarespace", "have"], ["Typeform", "have"], ["Intake form", "build"]], needs: ["One official channel"], obstacles: ["Old links keep working"], sources: ["https://teststudio.com/contact", "https://made-up.example/x"], validate: ["Volume"] },
    { id: "quiz", top: true, category: "Products & Offerings", title: "A class finder", why: "Fewer repeat questions.", prompted: [["peer", "Peer has a quiz."]], build: "Short quiz.", experiment: "Table of top five questions.", effort: ["Low", "Writing."], value: ["Medium", "Fewer emails."], sources: ["https://peerclay.com/classes"], validate: ["Top questions"] },
    { id: "bad", category: "Nonsense", title: "Bad category", prompted: [["site", "x"]] },
    { id: "nothing", category: "Admin & Operations", title: "No evidence", prompted: [] },
  ],
  foundations: [{ item: "A written deposit policy", for: "deposits" }],
  pitfalls: ["Switching every channel at once."],
  inspiration: { themes: [{ theme: "Help people choose", detail: "Both peers guide class choice.", peers: ["Peer Clay"], opportunity: "quiz" }],
    profiles: [{ name: "Peer Clay", url: "https://peerclay.com", moat: "A class finder quiz.", offers: [["Classes", "seen"]], tech_stack: [{ text: "Shopify", basis: "maybe" }], borrow: "A quiz.", stand_apart: "Parties." }, { name: "Invented Co", moat: "x" }] },
};

function mockClaude(replies) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes("api.anthropic.com")) throw new Error("unexpected fetch " + url);
    const body = JSON.parse(init.body);
    calls.push(body);
    const next = replies.shift();
    return new Response(JSON.stringify({ stop_reason: next.stop || "end_turn", content: next.content || [{ type: "text", text: JSON.stringify(next.json) }], usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200 });
  };
  return { fetchImpl, calls };
}

const validRaw = { website: "teststudio.com", room: "Creative work", stuck: "Questions by email get lost.", admire: "Peer Clay", consent: true, email: "a@b.co" };

test("cleanInput normalizes the URL and requires consent", () => {
  const { input, errors } = cleanInput(validRaw);
  assert.equal(errors.length, 0);
  assert.equal(input.website, "https://teststudio.com");
  assert.equal(input.domain, "teststudio.com");
  assert.ok(cleanInput({ ...validRaw, consent: false }).errors.length);
  assert.ok(cleanInput({ ...validRaw, website: "http://localhost:8080" }).errors.length);
  assert.ok(cleanInput({ stuck: "x", consent: true }).errors.length, "needs website or description");
  assert.equal(cleanInput({ stuck: "x", consent: true, describe: "A bakery" }).errors.length, 0, "no-website route works");
});

test("normalizeBrief drops unsupported items, bad sources, and em dashes", () => {
  const { brief, problems } = normalizeBrief(DRAFT, ["https://teststudio.com/contact", "https://peerclay.com/classes"]);
  assert.equal(brief.opportunities.length, 2);
  assert.ok(!brief.opportunities[0].title.includes("—"));
  assert.deepEqual(brief.opportunities[0].sources, ["https://teststudio.com/contact"]);
  assert.ok(problems.some((p) => p.includes("unknown category")));
  assert.ok(problems.some((p) => p.includes("nothing prompted it")));
  assert.equal(brief.sample, false);
});

test("normalizeBrief caps at 10 items and 3 top picks", () => {
  const many = { opportunities: Array.from({ length: 14 }, (_, i) => ({ id: "o" + i, top: true, category: "Admin & Operations", title: "Item " + i, prompted: [["told", "said so"]] })) };
  const { brief } = normalizeBrief(many, []);
  assert.equal(brief.opportunities.length, 10);
  assert.equal(brief.opportunities.filter((o) => o.top).length, 3);
});

test("parseJson tolerates text around the JSON", () => {
  assert.deepEqual(parseJson('Here you go:\n{"a":1}\nThanks'), { a: 1 });
  assert.throws(() => parseJson("no json"));
});

test("runScan runs all four stages with the right tools and limits", async () => {
  const { fetchImpl, calls } = mockClaude([{ json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const { input } = cleanInput(validRaw);
  const out = await runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl });
  assert.equal(calls.length, 4);
  const fetchTool = calls[0].tools.find((t) => t.name === "web_fetch");
  assert.deepEqual(fetchTool.allowed_domains, ["teststudio.com", "www.teststudio.com"], "stage 1 may only fetch the visitor's domain");
  assert.ok(calls[1].tools.some((t) => t.name === "web_search"), "stage 2 can search");
  assert.ok(!calls[2].tools && !calls[3].tools, "synthesis and review have no tools");
  assert.equal(out.brief.opportunities.length, 2);
  assert.deepEqual(out.brief.opportunities[0].sources, ["https://teststudio.com/contact"]);
});

test("research runs on Sonnet, writing and review on Opus at high effort, with current web tools", async () => {
  const { fetchImpl, calls } = mockClaude([{ json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const { input } = cleanInput(validRaw);
  await runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl });
  assert.deepEqual(calls.map((c) => c.model), ["claude-sonnet-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-opus-5-5"]);
  assert.deepEqual(calls.map((c) => c.output_config.effort), ["medium", "medium", "high", "high"]);
  assert.ok(calls.every((c) => c.thinking.type === "adaptive" && c.fallbacks === "default"));
  assert.equal(calls[0].tools[0].type, "web_fetch_20260318");
  assert.ok(calls[1].tools.some((t) => t.type === "web_search_20260318"));
  assert.ok(calls.every((c) => c.max_tokens >= 16000), "room for thinking as well as the JSON");
});

test("API failures name their cause", () => {
  assert.equal(upstreamError(401, '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}').cause, "key");
  assert.equal(upstreamError(400, '{"error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}').cause, "billing");
  assert.equal(upstreamError(404, '{"error":{"type":"not_found_error","message":"model: claude-x"}}').cause, "model");
  assert.equal(upstreamError(529, "").cause, "outage");
});

test("checkClaude reports an expired key without throwing", async () => {
  const fetchImpl = async () => new Response('{"error":{"type":"authentication_error","message":"invalid x-api-key"}}', { status: 401 });
  const r = await checkClaude({ ANTHROPIC_API_KEY: "old" }, "claude-opus-5-5", fetchImpl);
  assert.equal(r.ok, false);
  assert.equal(r.cause, "key");
});

test("runScan follows pause_turn continuations", async () => {
  const { fetchImpl, calls } = mockClaude([
    { stop: "pause_turn", content: [{ type: "server_tool_use", id: "x", name: "web_fetch", input: {} }] },
    { json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT },
  ]);
  const { input } = cleanInput(validRaw);
  await runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl });
  assert.equal(calls.length, 5);
  assert.equal(calls[1].messages.length, 2, "paused turn is sent back unchanged");
});

test("no-website route skips the site stage", async () => {
  const { fetchImpl, calls } = mockClaude([{ json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const { input } = cleanInput({ describe: "A pottery studio", stuck: "Questions get lost", consent: true, admire: "Peer Clay" });
  await runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl });
  assert.equal(calls.length, 3);
});

test("API refuses when switched off, unguarded, or missing fields", async () => {
  const req = (body) => new Request("https://kernel-collective.com/api/scan", { method: "POST", headers: { "content-type": "application/json", origin: "https://kernel-collective.com" }, body: JSON.stringify(body) });
  let r = await onRequestPost({ request: req(validRaw), env: {} });
  assert.equal(r.status, 503);
  r = await onRequestPost({ request: req({ website: "x.com" }), env: { SCAN_ENABLED: "true" } });
  assert.equal(r.status, 422);
  r = await onRequestPost({ request: req(validRaw), env: { SCAN_ENABLED: "true", ANTHROPIC_API_KEY: "k" } });
  const d = await r.json();
  assert.equal(r.status, 429, "no Turnstile secret: the live scan fails closed");
  assert.ok(!JSON.stringify(d).includes("k\""), "no secrets leak");
});

test("API returns a ready brief when human review is off", async () => {
  const { fetchImpl } = mockClaude([{ json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const realFetch = globalThis.fetch; globalThis.fetch = fetchImpl;
  try {
    const request = new Request("https://kernel-collective.com/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(validRaw) });
    const r = await onRequestPost({ request, env: { SCAN_ENABLED: "true", HUMAN_REVIEW: "false", ALLOW_UNGUARDED: "true", ANTHROPIC_API_KEY: "k" } });
    const d = await r.json();
    assert.equal(d.status, "ready");
    assert.equal(d.brief.opportunities.length, 2);
  } finally { globalThis.fetch = realFetch; }
});

test("API with KV starts a job instead of running everything", async () => {
  const { fetchImpl } = mockClaude([{ json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const store = new Map();
  const kv = { get: async (k) => store.get(k) || null, put: async (k, v) => store.set(k, v) };
  const realFetch = globalThis.fetch; globalThis.fetch = fetchImpl;
  try {
    const request = new Request("https://kernel-collective.com/api/scan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(validRaw) });
    const r = await onRequestPost({ request, env: { SCAN_ENABLED: "true", SCAN_KV: kv, ANTHROPIC_API_KEY: "k", ALLOW_UNGUARDED: "true" } });
    const d = await r.json();
    assert.equal(d.status, "started");
    assert.ok([...store.keys()].some((k) => k.startsWith("job:")));
    assert.ok([...store.keys()].some((k) => k.endsWith(":all")), "daily counter recorded");
  } finally { globalThis.fetch = realFetch; }
});

test("v2 brief: ratings, tools, inspiration, foundations", () => {
  const { brief, problems } = normalizeBrief(DRAFT, [], { haveTools: ["Squarespace"], peerNames: ["Peer Clay"] });
  const o = brief.opportunities[0];
  assert.deepEqual(o.value[0], 3); assert.deepEqual(o.complexity[0], 1);
  assert.deepEqual(o.tools.map((t) => t[1]), ["have", "add", "build"], "unknown have tool becomes add");
  assert.equal(brief.opportunities[1].complexity[0], 1, "old effort words map to 1-3");
  assert.equal(brief.inspiration.profiles.length, 1, "profiles not in the research are dropped");
  assert.deepEqual(brief.inspiration.profiles[0].tech_stack, [["Shopify", "inferred"]]);
  assert.equal(brief.inspiration.themes[0].opportunity, "quiz");
  assert.equal(brief.foundations[0].item, "A written deposit policy");
  assert.ok(problems.some((p) => p.includes("relabeled")));
  assert.ok(briefEmailHtml({}, brief, { eyebrow: "x", heading: "y", intro: "z", ctaHref: "https://a", ctaLabel: "Go" }).includes("A good place to start"));
});

test("stepwise flow: start, one stage per step, review, approve, founder link", async () => {
  const { fetchImpl } = mockClaude([{ json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT }]);
  const store = new Map(); const sent = [];
  const kv = { get: async (k) => store.get(k) || null, put: async (k, v) => store.set(k, v) };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).includes("resend.com")) { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); } return fetchImpl(url, init); };
  const env = { SCAN_ENABLED: "true", SCAN_KV: kv, ANTHROPIC_API_KEY: "k", ALLOW_UNGUARDED: "true", RESEND_API_KEY: "r", FROM_EMAIL: "Kernel <scan@x.com>", NOTIFY_EMAIL: "hello@x.com" };
  const post = (url, body) => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    let d = await (await onRequestPost({ request: post("https://k.com/api/scan", validRaw), env })).json();
    assert.equal(d.status, "started"); assert.deepEqual(d.stages, ["site", "peers", "synthesis", "review"]);
    const { id, key } = d;
    const bad = await stepPost({ request: post("https://k.com/api/scan-step", { id, key: "wrong" }), env });
    assert.equal(bad.status, 404, "wrong key is refused");
    const seenNext = [];
    for (let i = 0; i < 4; i++) { d = await (await stepPost({ request: post("https://k.com/api/scan-step", { id, key }), env })).json(); seenNext.push(d.next || d.status); }
    assert.deepEqual(seenNext, ["peers", "synthesis", "review", "queued"]);
    assert.equal(sent.length, 1, "Kernel was emailed"); assert.ok(sent[0].html.includes("Review and send"));
    const rec = JSON.parse(store.get("brief:" + id));
    let r = await briefGet({ request: new Request(`https://k.com/api/brief?id=${id}&t=${rec.viewToken}`), env });
    assert.equal(r.status, 404, "founder link waits for approval");
    r = await approveGet({ request: new Request(`https://k.com/api/brief-approve?id=${id}&t=${rec.approveToken}`), env });
    assert.ok((await r.text()).includes("Send to a@b.co"), "GET only shows a confirm page");
    const fd = new FormData(); fd.append("id", id); fd.append("t", rec.approveToken);
    r = await approvePost({ request: new Request("https://k.com/api/brief-approve", { method: "POST", body: fd }), env });
    assert.equal(r.status, 200); assert.equal(sent.length, 2); assert.deepEqual(sent[1].to, ["a@b.co"]);
    r = await briefGet({ request: new Request(`https://k.com/api/brief?id=${id}&t=${rec.viewToken}`), env });
    const b = await r.json(); assert.equal(b.status, "ok"); assert.equal(b.brief.version, 2);
  } finally { globalThis.fetch = realFetch; }
});

test("parseJson handles fences, prose braces, and picks the real object", () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Notes {not json} then {"b":{"c":2}} done'), { b: { c: 2 } });
  assert.throws(() => parseJson('{"a": "unterminated'), /malformed/);
});

test("a malformed stage reply gets one repair call", async () => {
  const { fetchImpl, calls } = mockClaude([
    { content: [{ type: "text", text: '{"business_name": "Test", "observations": [ {"id": "s1", "text": "Says "hi" here", "url": "https://teststudio.com/"} ] }' }] },
    { json: SITE }, { json: PEERS }, { json: DRAFT }, { json: DRAFT },
  ]);
  const { input } = cleanInput(validRaw);
  const out = await runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl });
  assert.equal(calls.length, 5, "one extra call to repair the JSON");
  assert.ok(calls[1].system.includes("You fix broken JSON"));
  assert.equal(out.brief.opportunities.length, 2);
});

test("a cut-off reply is reported, not parsed", async () => {
  const { fetchImpl } = mockClaude([{ stop: "max_tokens", content: [{ type: "text", text: '{"business_name": "Te' }] }]);
  const { input } = cleanInput(validRaw);
  await assert.rejects(runScan(input, { ANTHROPIC_API_KEY: "test" }, { fetchImpl }), /ran out of room/);
});

function memKV() {
  const store = new Map();
  return { store,
    get: async (k) => (store.has(k) ? store.get(k).v : null),
    put: async (k, v, o) => store.set(k, { v, m: (o && o.metadata) || null }),
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k, metadata: store.get(k).m })), list_complete: true }),
  };
}

// The HQ gate, scan-to-lead intake and the Teach one scoring moved to the
// D1 back office when leads left KV. They are covered there, with more:
//   hq/test/api.mjs        the Access gate, including not_configured
//   hq/test/intake.mjs     a finished scan becoming a lead, idempotently
//   hq/test/scorecard.mjs  the bonus rule, both directions and halfway

test("Turnstile: siteverify is called, a wrong secret is named, other hosts are refused", async () => {
  const env = { TURNSTILE_SECRET: "s", ALLOWED_ORIGIN: "https://kernel-collective.com" };
  const calls = [];
  const reply = (data) => async (url, init) => { calls.push(String(url)); return new Response(JSON.stringify(data)); };
  assert.deepEqual(await verifyTurnstile(env, "t", "1.2.3.4", reply({ success: true, hostname: "kernel-collective.com" })), { ok: true });
  assert.ok(calls[0].endsWith("/turnstile/v0/siteverify"));
  await assert.rejects(verifyTurnstile(env, "t", "", reply({ success: true, hostname: "evil.example" })));
  await assert.rejects(verifyTurnstile(env, "t", "", reply({ success: false, "error-codes": ["invalid-input-secret"] })), /set up correctly/);
  await assert.rejects(verifyTurnstile({}, "t", ""), /isn't set up/);
  assert.equal((await checkTurnstile(env, reply({ success: false, "error-codes": ["invalid-input-response"] }))).ok, true);
  assert.equal((await checkTurnstile(env, reply({ success: false, "error-codes": ["invalid-input-secret"] }))).cause, "wrong-secret");
});

test("synthesis leans toward Kernel's back-office builds without naming clients", async () => {
  const { OPPORTUNITY_SYNTHESIS_SYSTEM } = await import("../prompts/opportunity-synthesis.js");
  const { KERNEL_BUILDS } = await import("../prompts/kernel-builds.js");
  assert.ok(OPPORTUNITY_SYNTHESIS_SYSTEM.includes("In-thread reply drafting") && OPPORTUNITY_SYNTHESIS_SYSTEM.includes("Records from email"));
  assert.ok(!/feral|lunisa|woodland|moberg|flight deck|north ventures/i.test(JSON.stringify(KERNEL_BUILDS)), "no client names in what prospects might see");
});

test("a matched build carries its screenshot; an unknown id carries nothing", () => {
  const raw = { ...DRAFT, opportunities: [{ ...DRAFT.opportunities[0], kernel_build: "inbox" }, { ...DRAFT.opportunities[1], kernel_build: "made-up" }] };
  const { brief } = normalizeBrief(raw, [], {});
  assert.equal(brief.opportunities[0].proof.shot, "/assets/builds/inbox.webp");
  assert.equal(brief.opportunities[1].proof, null);
});

test("the reviewer's change log stays with Kernel, out of the founder's brief", async () => {
  const { normalizeBrief, founderBrief } = await import("../lib/validate.js");
  const { brief } = normalizeBrief({ business: "B", summary: "S", notes: "Based on your site. Reviewer changes: Reworded the why. Removed a tool.", opportunities: [] }, [], {});
  assert.equal(brief.notes, "Based on your site.");
  assert.deepEqual(brief.review_changes, ["Reworded the why.", "Removed a tool."]);
  const listed = normalizeBrief({ business: "B", notes: "Limits.", review_changes: ["Cut a claim."], opportunities: [] }, [], {}).brief;
  assert.deepEqual(listed.review_changes, ["Cut a claim."]);
  // briefs stored before the split still carry the log in notes
  const old = founderBrief({ business: "B", notes: "Limits. Reviewer changes: Cut a claim.", review_changes: ["x"] });
  assert.equal(old.notes, "Limits.");
  assert.equal("review_changes" in old, false);
});

test("every idea carries a path; diy ideas carry no build or screenshot", async () => {
  const { normalizeBrief } = await import("../lib/validate.js");
  const base = { category: "Admin & Operations", prompted: [["told", "x"]], value: [2, "r"], complexity: [1, "r"] };
  const { brief } = normalizeBrief({ business: "B", opportunities: [
    { ...base, id: "a", title: "A", path: "diy", build: "Something", kernel_build: "inbox" },
    { ...base, id: "b", title: "B", path: "build", build: "Built in", kernel_build: "inbox" },
    { ...base, id: "c", title: "C", build: "Built in" },
  ] }, [], {});
  const [a, b, c] = brief.opportunities;
  assert.equal(a.path, "diy"); assert.equal(a.build, ""); assert.equal(a.proof, null);
  assert.equal(b.path, "build"); assert.ok(b.proof);
  assert.equal(c.path, "start");
});
