// Minimal Claude Messages API client for Cloudflare Workers / Pages Functions.
// The API key is read from env.ANTHROPIC_API_KEY on the server. It is never
// sent to the browser.

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

// The 2026-03-18 web tools filter pages with code before they reach the model,
// so more of each page's useful text fits in the same token budget. They need a
// Claude 4.6 or later model, which every model the scan uses is.
export const TOOLS = {
  fetch: (opts = {}) => ({ type: "web_fetch_20260318", name: "web_fetch", ...opts }),
  search: (opts = {}) => ({ type: "web_search_20260318", name: "web_search", ...opts }),
};

// If a safety check declines a request, the API reruns it on a suitable
// fallback model inside the same call instead of returning nothing.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/**
 * Call Claude, following server-tool pauses until the turn ends.
 * Returns { text, urls, usage, stopReason }.
 */
export async function callClaude({ env, model, system, user, tools, maxTokens = 4000, effort, fetchImpl = fetch, maxContinuations = 4 }) {
  if (!env.ANTHROPIC_API_KEY) throw new ScanError("config", "ANTHROPIC_API_KEY is not set.");
  const messages = [{ role: "user", content: user }];
  const urls = new Set();
  const usage = { input_tokens: 0, output_tokens: 0, web_search_requests: 0 };
  let text = "";
  let stopReason = null;

  for (let i = 0; i <= maxContinuations; i++) {
    // Thinking is adaptive on every current model; it is set here so the
    // request reads the same whichever model the env names. Thinking tokens
    // count toward max_tokens, so callers leave room for them.
    const body = { model, max_tokens: maxTokens, system, messages, thinking: { type: "adaptive" } };
    if (effort) body.output_config = { effort };
    if (env.SCAN_FALLBACKS !== "off") body.fallbacks = "default";
    if (tools && tools.length) body.tools = tools;
    const headers = { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": API_VERSION };
    if (body.fallbacks) headers["anthropic-beta"] = FALLBACK_BETA;
    const res = await fetchImpl(API_URL, { method: "POST", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw upstreamError(res.status, detail);
    }
    const data = await res.json();
    stopReason = data.stop_reason;
    if (stopReason === "refusal") {
      throw new ScanError("refusal", "Claude declined this request.", JSON.stringify(data.stop_details || {}).slice(0, 300));
    }
    if (data.usage) {
      usage.input_tokens += data.usage.input_tokens || 0;
      usage.output_tokens += data.usage.output_tokens || 0;
      const st = data.usage.server_tool_use || {};
      usage.web_search_requests += st.web_search_requests || 0;
    }
    for (const block of data.content || []) {
      if (block.type === "text") text += block.text;
      collectUrls(block, urls);
    }
    if (stopReason !== "pause_turn") break;
    // Send the paused assistant turn back unchanged so Claude can continue.
    messages.push({ role: "assistant", content: data.content });
  }
  return { text, urls: [...urls], usage, stopReason };
}

function collectUrls(block, urls) {
  if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
    block.content.forEach((r) => r && r.url && urls.add(r.url));
  }
  if (block.type === "web_fetch_tool_result" && block.content && block.content.url) {
    urls.add(block.content.url);
  }
  if (block.type === "text" && Array.isArray(block.citations)) {
    block.citations.forEach((c) => c && c.url && urls.add(c.url));
  }
}

/** Pull the JSON object out of a model reply. Tolerates code fences, prose around
 * the JSON, and braces inside that prose: it tries every top-level object it can
 * find and returns the largest one that parses. */
export function parseJson(text) {
  const t = String(text || "").replace(/```(?:json)?/gi, "");
  const candidates = [];
  const first = t.indexOf("{"), last = t.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(t.slice(first, last + 1));
  for (let i = t.indexOf("{"); i !== -1; i = t.indexOf("{", i + 1)) {
    const end = matchBrace(t, i);
    if (end !== -1) candidates.push(t.slice(i, end + 1));
  }
  let best = null, size = -1;
  for (const c of candidates) {
    if (c.length <= size) continue;
    try { const v = JSON.parse(c); if (v && typeof v === "object") { best = v; size = c.length; } } catch (e) { /* try the next one */ }
  }
  if (best) return best;
  if (first === -1) throw new ScanError("format", "The model did not return JSON.", t.slice(0, 300));
  throw new ScanError("format", "The model returned malformed JSON.", `length ${t.length}; ends: ${t.slice(-200)}`);
}

function matchBrace(t, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Name the cause of a failed API call, so logs and HQ's check say what to fix. */
export function upstreamError(status, detail = "") {
  let type = "", message = "";
  try { const e = JSON.parse(detail).error || {}; type = e.type || ""; message = e.message || ""; } catch (e) { /* not JSON */ }
  let cause = "unknown";
  if (status === 401 || type === "authentication_error") cause = "key";            // missing, revoked or mistyped key
  else if (status === 403 || type === "permission_error") cause = "permission";
  else if (/credit balance|billing|spend limit|usage limit/i.test(message)) cause = "billing";
  else if (status === 404 || type === "not_found_error") cause = "model";          // retired or misspelled model id
  else if (status === 429 || type === "rate_limit_error") cause = "rate";
  else if (status === 529 || status >= 500 || type === "overloaded_error") cause = "outage";
  else if (status === 400) cause = "request";
  const err = new ScanError("upstream", `Claude API error ${status} (${cause})`, `${type} ${message || detail.slice(0, 400)}`.trim());
  err.status = status; err.cause = cause; err.apiMessage = message;
  return err;
}

/** One tiny call to confirm the key, model and billing work. Used by HQ's check. */
export async function checkClaude(env, model, fetchImpl = fetch) {
  const t0 = Date.now();
  try {
    const r = await callClaude({ env, model, fetchImpl, maxTokens: 1024, effort: "low", system: "Reply with the single word ok.", user: "ping" });
    return { ok: true, model, ms: Date.now() - t0, reply: r.text.trim().slice(0, 20) };
  } catch (err) {
    return { ok: false, model, ms: Date.now() - t0, status: err.status || null, cause: err.cause || err.kind || "unknown", message: err.apiMessage || err.message };
  }
}

export class ScanError extends Error {
  constructor(kind, message, detail) {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}
