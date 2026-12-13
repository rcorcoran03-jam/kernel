// Abuse and cost protection. A scan makes several paid AI calls, so the
// endpoint refuses to run without at least one guard unless explicitly allowed.
import { ScanError } from "./claude.js";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

async function siteverify(env, token, ip, fetchImpl) {
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  const res = await fetchImpl(SITEVERIFY, { method: "POST", body });
  return res.json().catch(() => ({}));
}

/** Validate the widget's token server-side. Fails closed: a live scan with no
 * secret refuses to run unless ALLOW_UNGUARDED is set for local testing. */
export async function verifyTurnstile(env, token, ip, fetchImpl = fetch) {
  if (!env.TURNSTILE_SECRET) {
    if (env.ALLOW_UNGUARDED === "true") return { skipped: true };
    console.error("turnstile: TURNSTILE_SECRET is not set; refusing the scan");
    throw new ScanError("guard", "The scan's verification isn't set up yet. Please start a conversation instead.");
  }
  if (!token) throw new ScanError("guard", "Please complete the verification check.");
  const data = await siteverify(env, token, ip, fetchImpl);
  const codes = data["error-codes"] || [];
  if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) {
    // The secret doesn't match any widget: every scan fails until it is replaced.
    console.error("turnstile: TURNSTILE_SECRET is wrong", codes.join(","));
    throw new ScanError("guard", "The scan's verification isn't set up correctly. Please start a conversation instead.");
  }
  if (!data.success) {
    console.warn("turnstile: rejected", codes.join(","));
    throw new ScanError("guard", "Verification failed. Please refresh and try again.");
  }
  // A token solved on another site is valid for that site's widget only if
  // it shares this secret, but check the hostname anyway.
  const hosts = String(env.ALLOWED_ORIGIN || "").split(",").map((o) => o.trim().replace(/^https?:\/\//, "")).filter(Boolean);
  if (data.hostname && hosts.length && !hosts.includes(data.hostname)) {
    console.warn("turnstile: token from unexpected host", data.hostname);
    throw new ScanError("guard", "Verification failed. Please refresh and try again.");
  }
  return { ok: true };
}

/** For HQ's check: send a dummy token. Cloudflare answers invalid-input-response
 * when the secret is right, and invalid-input-secret when it is not. */
export async function checkTurnstile(env, fetchImpl = fetch) {
  if (!env.TURNSTILE_SECRET) return { ok: false, cause: "missing", message: "TURNSTILE_SECRET is not set." };
  const data = await siteverify(env, "kernel-hq-check", "", fetchImpl).catch((e) => ({ "error-codes": ["fetch-failed"] }));
  const codes = data["error-codes"] || [];
  if (codes.includes("invalid-input-secret")) return { ok: false, cause: "wrong-secret", codes, message: "TURNSTILE_SECRET doesn't match a Turnstile widget." };
  if (codes.includes("invalid-input-response")) return { ok: true, codes, message: "Secret accepted by Cloudflare." };
  return { ok: false, cause: "unknown", codes };
}

export async function checkLimits(env, ip) {
  const kv = env.SCAN_KV;
  if (!kv) {
    if (!env.TURNSTILE_SECRET && env.ALLOW_UNGUARDED !== "true") {
      throw new ScanError("config", "The scan is not protected yet. Add Turnstile or a SCAN_KV binding before going live.");
    }
    return { skipped: true };
  }
  const day = new Date().toISOString().slice(0, 10);
  const perIp = parseInt(env.MAX_SCANS_PER_IP_PER_DAY || "3", 10);
  const perDay = parseInt(env.MAX_SCANS_PER_DAY || "25", 10);
  const ipKey = `rl:${day}:${ip || "unknown"}`, dayKey = `rl:${day}:all`;
  const [ipCount, dayCount] = await Promise.all([kv.get(ipKey), kv.get(dayKey)]).then((v) => v.map((x) => parseInt(x || "0", 10)));
  if (dayCount >= perDay) throw new ScanError("limit", "Today's scans are fully booked. Please try again tomorrow, or start a conversation instead.");
  if (ipCount >= perIp) throw new ScanError("limit", "You've reached today's scan limit. Start a conversation and we'll pick it up from there.");
  // KV is eventually consistent, so these limits are approximate. Good enough for cost control at this scale.
  await Promise.all([
    kv.put(ipKey, String(ipCount + 1), { expirationTtl: 60 * 60 * 26 }),
    kv.put(dayKey, String(dayCount + 1), { expirationTtl: 60 * 60 * 26 }),
  ]);
  return { ok: true };
}
