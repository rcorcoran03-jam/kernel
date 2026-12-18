// Human review: store the brief, email Kernel a branded copy with an approve
// link, and (after approval) email the founder a private link to their brief.
// Email uses Resend (https://resend.com) when RESEND_API_KEY is set.
import { founderBrief } from "./validate.js";

const SITE = (env) => (env.SITE_URL || "https://kernel-collective.com").replace(/\/$/, "");
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dots = (n, fill) => [1, 2, 3].map((i) => `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:3px;border:1.5px solid ${fill};${i <= n ? `background:${fill};` : ""}"></span>`).join("");
const PATH = { diy: ["Do it yourself", "#E4EDDF", "#2F5134"], start: ["Start yourself", "#F3E8CF", "#6E521C"], build: ["Worth building", "#2F3F36", "#F2E6C4"] };
const pathTag = (o) => PATH[o.path] ? `<span style="display:inline-block;font-family:Menlo,Consolas,monospace;font-size:9px;letter-spacing:1.5px;text-transform:uppercase;padding:3px 7px;border-radius:10px;background:${PATH[o.path][1]};color:${PATH[o.path][2]}">${PATH[o.path][0]}</span>` : "";
const KIND = { have: "have", add: "add", build: "build", write: "write" };

export function token() {
  const b = new Uint8Array(18); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]);
}

export function briefToText(brief, input) {
  const lines = [
    `KERNEL OPPORTUNITY SCAN: ${brief.business}`,
    input ? `From: ${input.name || "(no name)"} <${input.email || "no email"}>  Website: ${input.website || "none"}` : "",
    "", brief.summary || "", brief.notes ? `What this is based on: ${brief.notes}` : "",
    ...(input && (brief.review_changes || []).length ? ["", "What the Claude review pass changed (only Kernel sees this):", ...brief.review_changes.map((c) => `- ${c}`)] : []), "",
  ];
  brief.opportunities.forEach((o, i) => {
    lines.push(`${i + 1}. ${o.title}${o.top ? "  [good place to start]" : ""}${PATH[o.path] ? `  (${PATH[o.path][0]})` : ""}`);
    lines.push(`   ${o.category}  |  Value ${o.value[0]}/3  Complexity ${o.complexity[0]}/3`);
    o.prompted.forEach((p) => lines.push(`   [${p[0]}] ${p[1]}`));
    lines.push(`   Why: ${o.why}`);
    if (o.try_now && o.try_now.steps) lines.push(`   Try it this week: ${o.try_now.steps}`);
    if (o.try_now && o.try_now.prompt) lines.push(`   Prompt to paste:`, ...o.try_now.prompt.split("\n").map((l) => `     ${l}`));
    if (o.build) lines.push(`   ${o.path === "build" ? "What Kernel could build" : "If it proves worth it, Kernel could build"}: ${o.build}`);
    lines.push(`   First experiment: ${o.experiment}`);
    if (o.tools.length) lines.push(`   Tools: ${o.tools.map((t) => `${t[0]} (${t[1]})`).join(", ")}`);
    if (o.needs.length) lines.push(`   Needs first: ${o.needs.join("; ")}`);
    if (o.obstacles.length) lines.push(`   Obstacles: ${o.obstacles.join("; ")}`);
    if (o.validate.length) lines.push(`   Validate: ${o.validate.join("; ")}`);
    if (o.sources.length) lines.push(`   Sources: ${o.sources.join(" ")}`);
    lines.push("");
  });
  const insp = brief.inspiration || {};
  if ((insp.profiles || []).length) {
    lines.push("INSPIRATION");
    (insp.themes || []).forEach((t) => lines.push(`- ${t.theme}: ${t.detail}`));
    insp.profiles.forEach((p) => lines.push(`* ${p.name}: moat: ${p.moat} | borrow: ${p.borrow} | stand apart: ${p.stand_apart}`));
    lines.push("");
  }
  if ((brief.foundations || []).length) lines.push("FOUNDATIONS", ...brief.foundations.map((f) => `- ${f.item}${f.for ? ` (for ${f.for})` : ""}`), "");
  if ((brief.pitfalls || []).length) lines.push("PITFALLS", ...brief.pitfalls.map((p) => `- ${p}`), "");
  return lines.join("\n");
}

/** A compact, Kernel-branded HTML email of the brief. Table layout and inline styles for email clients. */
export function briefEmailHtml(env, brief, { eyebrow, heading, contact, intro, review, briefHref, briefLabel, ctaHref, ctaLabel, secondary }) {
  const G = "#2F3F36", BR = "#D2AA5A", BI = "#7A5C24", INK = "#23302A", INK2 = "#4A564E", IV = "#FBF8EF", RULE = "#E4DFD0";
  const mono = "font-family:'DM Mono',Menlo,Consolas,monospace;font-size:10px;letter-spacing:2px;text-transform:uppercase;";
  const opps = brief.opportunities || [];
  const top = opps.filter((o) => o.top);
  const rest = opps.filter((o) => !o.top);
  const built = opps.filter((o) => o.proof).length;
  const diy = opps.filter((o) => o.path === "diy").length;
  const tools = (o) => o.tools.map((t) => `<span style="display:inline-block;font-size:11px;padding:2px 7px;margin:0 4px 4px 0;border:1px solid #D9D4C4;border-radius:10px;background:#fff;color:${INK}">${esc(t[0])} <span style="${mono}font-size:8px;color:${BI}">${KIND[t[1]] || ""}</span></span>`).join("");
  const rates = (o) => `<div style="margin:8px 0 6px;font-size:11px;color:${INK2}">${dots(o.value[0], BR)} value &nbsp;&nbsp; ${dots(o.complexity[0], G)} complexity</div>`;
  const prompt = (o) => o.try_now && o.try_now.prompt ? `<div style="margin-top:8px;background:#F4EFE2;border-radius:6px;padding:10px 12px"><div style="${mono}font-size:9px;color:${BI};margin-bottom:5px">Prompt to paste into your AI assistant</div><div style="font-family:Menlo,Consolas,monospace;font-size:11.5px;line-height:1.55;color:${INK};white-space:pre-wrap">${esc(o.try_now.prompt)}</div></div>` : "";
  const tryLine = (o) => o.try_now && o.try_now.steps ? `<div style="font-size:13px;color:${INK};margin-top:8px;line-height:1.5"><b style="color:${G}">Try it this week.</b> ${esc(o.try_now.steps)}</div>` : o.experiment ? `<div style="font-size:13px;color:${INK};margin-top:8px;line-height:1.5"><b style="color:${G}">First experiment.</b> ${esc(o.experiment)}</div>` : "";
  const proof = (o) => o.proof ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr><td><img src="${SITE(env)}${esc(o.proof.shot.replace(/\.webp$/, ".jpg"))}" width="300" alt="${esc(o.proof.name)}, shown with sample data" style="display:block;width:300px;max-width:100%;height:auto;border:1px solid #D9D4C4;border-radius:6px"></td></tr><tr><td style="padding-top:6px;font-size:11.5px;color:${INK2}"><span style="${mono}font-size:9px;color:${BI}">Built before</span> &nbsp;${esc(o.proof.name)}. If it proves worth it, Kernel can shape this for you.</td></tr></table>` : "";
  const card = (o, i) => `<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFDF7;border:1px solid #E2D4B0;border-top:3px solid ${BR};border-radius:8px"><tr><td style="padding:14px 16px 16px">
      <div style="${mono}font-size:9px;color:${BI}">${i + 1} of ${top.length} &nbsp;·&nbsp; ${esc(o.category)} &nbsp;${pathTag(o)}</div>
      <div style="font-family:Georgia,serif;font-size:18px;line-height:1.3;color:${INK};margin:6px 0 5px">${esc(o.title)}</div>
      <div style="font-size:13.5px;color:${INK2};line-height:1.55">${esc(o.why)}</div>
      ${rates(o)}
      ${o.tools.length ? `<div>${tools(o)}</div>` : ""}
      ${tryLine(o)}
      ${prompt(o)}
      ${proof(o)}
    </td></tr></table></td></tr>`;
  const list = (title, items) => items.length ? `<tr><td style="padding:16px 0 4px"><div style="${mono}color:${BI}">${title}</div><ul style="margin:8px 0 0;padding-left:18px;font-size:13px;color:${INK2};line-height:1.55">${items.map((x) => `<li style="margin:0 0 4px">${x}</li>`).join("")}</ul></td></tr>` : "";
  const button = (href, label, light) => `<a href="${esc(href)}" style="display:inline-block;background:${light ? "transparent" : BR};color:${light ? "#EFEADB" : G};border:1px solid ${light ? "rgba(239,234,219,.5)" : BR};text-decoration:none;border-radius:30px;padding:${light ? "9px 18px" : "12px 22px"};font-size:11px;letter-spacing:2px;text-transform:uppercase;font-weight:bold">${esc(label)}</a>`;
  const stat = (n, label) => `<td style="padding:0 18px 0 0;font-size:12px;color:#C9C3B0;white-space:nowrap"><span style="font-family:Georgia,serif;font-size:20px;color:#fff">${n}</span>&nbsp; ${label}</td>`;
  const insp = brief.inspiration || {};
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#E9E4D6;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E9E4D6;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:${IV};border-radius:10px;overflow:hidden">
  <tr><td style="background:${G};padding:22px 26px 24px">
    <img src="${SITE(env)}/assets/kernel-lab-wordmark.png" width="132" alt="Kernel Lab" style="display:block;margin-bottom:14px">
    <div style="${mono}color:#D9B872">${esc(eyebrow)}</div>
    <div style="font-family:Georgia,serif;font-size:26px;line-height:1.2;color:#fff;margin:8px 0 0">${esc(heading)}</div>
    ${contact ? `<div style="font-size:12.5px;line-height:1.7;color:#C9C3B0;margin-top:8px">${contact}</div>` : ""}
    <div style="font-size:15px;color:#EFEADB;line-height:1.6;margin-top:16px;padding-top:16px;border-top:1px solid rgba(217,184,114,.28)">${intro}</div>
    ${opps.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px"><tr>${stat(opps.length, opps.length === 1 ? "idea" : "ideas")}${stat(top.length, "to start with")}${diy ? stat(diy, "to do yourself") : ""}${built ? stat(built, "built before") : ""}</tr></table>` : ""}
    ${briefHref ? `<div style="margin-top:18px">${button(briefHref, briefLabel || "Open the full brief", true)}</div>` : ""}
  </td></tr>
  ${review ? `<tr><td style="padding:18px 26px 0">${review}</td></tr>` : ""}
  <tr><td style="padding:6px 26px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td style="padding:16px 0 12px"><div style="${mono}color:${BI}">A good place to start</div><div style="font-size:13px;color:${INK2};line-height:1.55;margin-top:6px">Each idea has something you can try this week on your own, with a prompt for the AI assistant you already use. Treat what comes back as a first draft, and leave names, health details and payment information out of general AI tools.</div></td></tr>
    ${top.map(card).join("")}
    ${rest.length ? `<tr><td style="padding:10px 0 4px"><div style="${mono}color:${BI}">More ideas in the full brief</div></td></tr>${rest.map((o) => `<tr><td style="padding:10px 0;border-bottom:1px solid ${RULE}"><div style="font-size:14px;color:${INK};line-height:1.4">${esc(o.title)} &nbsp;${pathTag(o)}</div>${o.try_now && o.try_now.steps ? `<div style="font-size:12.5px;color:${INK2};line-height:1.5;margin-top:3px">${esc(o.try_now.steps)}</div>` : ""}</td></tr>`).join("")}` : ""}
    ${list("Inspiration from businesses you admire", (insp.themes || []).map((t) => `<b style="color:${INK}">${esc(t.theme)}.</b> ${esc(t.detail)}`))}
    ${list("Foundations to put in place", (brief.foundations || []).map((f) => esc(f.item) + (f.for ? ` <span style="color:${BI}">· ${esc(f.for)}</span>` : "")))}
    ${list("Watch for", (brief.pitfalls || []).map(esc))}
  </table></td></tr>
  <tr><td style="padding:20px 26px 24px" align="left">
    ${button(ctaHref, ctaLabel)}
    ${secondary ? `<div style="font-size:12px;color:${INK2};margin-top:12px">${secondary}</div>` : ""}
  </td></tr>
  <tr><td style="background:#F4EFE2;padding:12px 26px;font-size:11px;color:${INK2};line-height:1.5">A first draft to validate, drawn only from your answers, your public website, and public pages of other businesses. Tools are examples to confirm, not endorsements. kernel-collective.com</td></tr>
</table></td></tr></table></body></html>`;
}

export async function storeBrief(env, id, record) {
  if (!env.SCAN_KV) return false;
  // Kept with no expiry so Kernel HQ can always open a lead's brief.
  await env.SCAN_KV.put(`brief:${id}`, JSON.stringify(record));
  return true;
}
export async function loadBrief(env, id) {
  if (!env.SCAN_KV || !/^[a-f0-9-]{36}$/.test(id || "")) return null;
  const v = await env.SCAN_KV.get(`brief:${id}`);
  return v ? JSON.parse(v) : null;
}

async function send(env, msg, fetchImpl) {
  if (!env.RESEND_API_KEY || !env.FROM_EMAIL) return false;
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.FROM_EMAIL, ...msg }),
  });
  return res.ok;
}

/** Email Kernel: the branded brief plus an approve link. */
export async function notifyKernel(env, { id, brief, input, problems, approveToken }, fetchImpl = fetch) {
  if (!env.NOTIFY_EMAIL) return false;
  const approve = `${SITE(env)}/api/brief-approve?id=${id}&t=${approveToken || ""}`;
  const preview = `${SITE(env)}/brief.html?id=${id}&t=${approveToken || ""}`;
  const link = (href, label) => `<a href="${esc(href)}" style="color:#D9B872;text-decoration:none">${esc(label)}</a>`;
  const site = input.website ? (/^https?:\/\//i.test(input.website) ? input.website : `https://${input.website}`) : "";
  const contact = [
    `<span style="color:#fff">${esc(input.name || "No name")}</span>`,
    input.email ? link(`mailto:${input.email}`, input.email) : "no email",
    site ? link(site, site.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")) : "",
  ].filter(Boolean).join(`<span style="color:#7F8A80">&nbsp;&nbsp;·&nbsp;&nbsp;</span>`);
  const mono = "font-family:'DM Mono',Menlo,Consolas,monospace;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#7A5C24;";
  const changes = brief.review_changes || [];
  const review = brief.notes || changes.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2ECDD;border-left:3px solid #D2AA5A;border-radius:4px"><tr><td style="padding:14px 16px;font-size:13px;line-height:1.55;color:#4A564E">
      ${brief.notes ? `<div style="${mono}">What this is based on</div><div style="margin:5px 0 0">${esc(brief.notes)}</div>` : ""}
      ${changes.length ? `<div style="${mono}margin-top:${brief.notes ? 14 : 0}px">What the Claude review pass changed <span style="color:#9A8F74;letter-spacing:1px">&middot; only you see this</span></div><ul style="margin:6px 0 0;padding-left:18px">${changes.map((c) => `<li style="margin:0 0 3px">${esc(c)}</li>`).join("")}</ul>` : ""}
    </td></tr></table>` : "";
  const text = briefToText(brief, input) + (problems && problems.length ? `\nAutomatic fixes: ${problems.join(" ")}\n` : "") + `\nPreview: ${preview}\nApprove and send: ${approve}\nScan id: ${id}\n`;
  const html = briefEmailHtml(env, brief, {
    eyebrow: "Opportunity Scan to review", heading: brief.business,
    contact, intro: esc(brief.summary), review, briefHref: preview, briefLabel: "Preview the full brief",
    ctaHref: approve, ctaLabel: "Review and send",
    secondary: `Nothing reaches the founder until you approve it. <a href="${esc(preview)}" style="color:#3E5045">Preview the full brief</a>${problems && problems.length ? ` · Automatic fixes: ${esc(problems.join(" "))}` : ""}`,
  });
  return send(env, { to: [env.NOTIFY_EMAIL], reply_to: input.email || undefined, subject: `Opportunity Scan to review: ${brief.business}`, text, html }, fetchImpl);
}

/** After approval: email the founder a private link to their brief. */
export async function sendToFounder(env, { id, record }, fetchImpl = fetch) {
  const { input, viewToken } = record;
  const brief = founderBrief(record.brief);
  if (!input.email) return false;
  const link = `${SITE(env)}/brief.html?id=${id}&t=${viewToken}`;
  const first = (input.name || "").split(" ")[0];
  const html = briefEmailHtml(env, brief, {
    eyebrow: "Your Opportunity Scan", heading: brief.business,
    intro: `${first ? esc(first) + ", h" : "H"}ere&rsquo;s your brief from the Kernel Opportunity Scan. It&rsquo;s a first draft to check against what you know, not a verdict.`,
    briefHref: link, briefLabel: "Open your full brief",
    ctaHref: link, ctaLabel: "Open your full brief",
    secondary: `Reply to this email to book your free follow&#8209;up call. We&rsquo;ll pick one idea and talk it through.`,
  });
  const text = `Here's your brief from the Kernel Opportunity Scan.\n\nOpen it here: ${link}\n\n` + briefToText(brief) + `\nReply to this email to book your free follow-up call.\n`;
  return send(env, { to: [input.email], reply_to: env.NOTIFY_EMAIL || undefined, subject: `Your Opportunity Scan: ${brief.business}`, text, html }, fetchImpl);
}
