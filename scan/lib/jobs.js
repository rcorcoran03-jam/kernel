// Scan jobs: the scan runs one stage per request so no single request is long.
// Job state lives in KV between requests.
import { STAGES, runStage, finishScan } from "./pipeline.js";
import { storeBrief, notifyKernel, token } from "./notify.js";
import { ScanError } from "./claude.js";
import { d1Adapter } from "../../hq/lib/db.js";
import { leadFromScan } from "../../hq/lib/intake.js";
import { alertNewLead } from "../../hq/lib/push.js";

const KEY = (id) => `job:${id}`;
const TTL = 60 * 60 * 6;
const LOCK_MS = 300 * 1000; // Opus at high effort can take a few minutes on the synthesis stage

export const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function createJob(env, input, { visitor = null } = {}) {
  const id = crypto.randomUUID();
  // The scan posts from the same browser that was tracked, so its cookie is
  // the whole attribution story. It arrives here and is needed at the end.
  const job = { id, secret: token(), input, visitor, next: STAGES[0], state: {}, createdAt: new Date().toISOString(), t0: Date.now() };
  await env.SCAN_KV.put(KEY(id), JSON.stringify(job), { expirationTtl: TTL });
  return job;
}

export async function loadJob(env, id, secret) {
  if (!/^[a-f0-9-]{36}$/.test(id || "")) return null;
  const v = await env.SCAN_KV.get(KEY(id));
  if (!v) return null;
  const job = JSON.parse(v);
  return job.secret === secret ? job : null;
}

const save = (env, job) => env.SCAN_KV.put(KEY(job.id), JSON.stringify(job), { expirationTtl: TTL });

/** Run the next stage of a job, or finish it. Returns a response body. */
export async function stepJob(env, job, opts = {}) {
  if (job.result) return job.result;
  if (job.lockedAt && Date.now() - job.lockedAt < LOCK_MS) return { status: "running", next: job.next, done: STAGES.slice(0, STAGES.indexOf(job.next)) };
  job.lockedAt = Date.now(); await save(env, job);
  try {
    await runStage(job.next, job.input, job.state, env, opts);
    const i = STAGES.indexOf(job.next);
    if (i < STAGES.length - 1) {
      job.next = STAGES[i + 1]; job.lockedAt = 0; job.failures = 0; await save(env, job);
      return { status: "running", next: job.next, done: STAGES.slice(0, i + 1) };
    }
    job.result = await finishJob(env, job, opts);
    job.lockedAt = 0; await save(env, job);
    return job.result;
  } catch (err) {
    job.lockedAt = 0; job.failures = (job.failures || 0) + 1; await save(env, job);
    throw err;
  }
}

async function finishJob(env, job, opts) {
  let brief, problems;
  try { ({ brief, problems } = finishScan(job.input, job.state)); }
  catch (err) { if (err instanceof ScanError && err.kind === "empty") return { status: "empty", message: err.message }; throw err; }
  const humanReview = env.HUMAN_REVIEW !== "false";
  const record = {
    createdAt: job.createdAt, input: job.input, brief,
    meta: { seconds: Math.round((Date.now() - job.t0) / 1000), usage: job.state.usage, problems, evidence: { site: job.state.site, peers: job.state.peers }, draft: job.state.draft },
    status: humanReview ? "pending" : "sent", approveToken: token(), viewToken: token(),
  };
  await storeBrief(env, job.id, record);
  // The brief matters more than the card: a scan must never fail because HQ
  // is unavailable, and a missed lead can be added by hand.
  if (env.DB) {
    const db = d1Adapter(env.DB);
    const lead = await leadFromScan(db, {
      id: job.id, input: job.input, brief, status: record.status, visitor: job.visitor || null,
    }).catch((e) => { console.error("lead save failed", e.message); return null; });
    // A push to Kernel's phones. Once per lead, and never the founder's problem.
    if (lead) await alertNewLead(db, env, lead.id, { fetcher: opts.fetchImpl || fetch }).catch((e) => console.error("lead alert failed", e.message));
  }
  if (humanReview) {
    await notifyKernel(env, { id: job.id, brief, input: job.input, problems, approveToken: record.approveToken }, opts.fetchImpl || fetch).catch(() => false);
    return { status: "queued", id: job.id, message: "Your scan is done. It's with Kernel for a quick human review, and we'll email your brief within one business day." };
  }
  return { status: "ready", id: job.id, brief };
}

export function errorBody(err) {
  const known = err instanceof ScanError;
  console.error("scan failed", known ? err.kind : "unknown", err.message, known && err.detail ? err.detail : "");
  if (known && ["guard", "limit", "empty"].includes(err.kind)) return [{ status: err.kind === "empty" ? "empty" : "error", message: err.message }, err.kind === "empty" ? 200 : 429];
  // The code names the cause (key, billing, model, rate, outage...) without
  // exposing the API's own message to visitors.
  const code = known ? (err.cause || err.kind) : "unknown";
  return [{ status: "error", retry: code !== "key" && code !== "billing" && code !== "model", code, message: "Something went wrong running the scan. Your answers are saved in the Start a conversation form on this page, so you can send them to us there." }, 500];
}
