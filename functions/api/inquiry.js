// POST /api/inquiry  The site's "Start a conversation" forms. Saves a lead to
// Kernel HQ and emails hello@ a copy. Accepts form data or JSON.
import { json } from "../../scan/lib/jobs.js";
import { d1Adapter } from "../../hq/lib/db.js";
import { create } from "../../hq/lib/leads.js";
import { alertNewLead } from "../../hq/lib/push.js";
import { addNote } from "../../hq/lib/events.js";
import { attributeLead, visitorFromCookie } from "../../hq/lib/track.js";

// Which form on the site sent it. Lab = Lab page (scans are their own source), Suite = Suite page, contact = homepage.
const FORMS = { "lab-inquiry": "Lab inquiry", "core-inquiry": "Suite inquiry", contact: "General inquiry" };
const PAGES = { "lab-inquiry": "the Lab page", "core-inquiry": "the Suite page", contact: "the homepage" };

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGIN || "").split(",").map((o) => o.trim()).filter(Boolean);
  if (allowed.length && origin && !allowed.includes(origin)) return json({ status: "error", message: "Not allowed." }, 403);
  let d = {};
  try {
    const ct = request.headers.get("content-type") || "";
    if (ct.includes("application/json")) d = await request.json();
    else { const f = await request.formData(); f.forEach((v, k) => { d[k] = typeof v === "string" ? v : ""; }); }
  } catch (e) { return json({ status: "error", message: "Couldn't read the form." }, 400); }
  if (d.company_site) return json({ status: "ok" }); // honeypot
  const email = String(d.email || "").trim(), name = String(d.name || "").trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ status: "error", message: "Please add your name and a valid email." }, 422);
  const form = FORMS[d.form] ? d.form : "contact";
  const business = String(d.business || d.company || "").trim();
  const carried = String(d.opportunity_scan || "").trim();
  const known = ["form", "name", "email", "message", "business", "company", "website", "phone", "opportunity_scan", "company_site", "interest"];
  const extra = Object.keys(d).filter((k) => !known.includes(k) && d[k]).map((k) => `${k}: ${d[k]}`).join("\n");
  const interest = /^class$/i.test(String(d.interest || "")) ? "Class" : "";
  const message = [interest ? "Interested in the community class." : "", String(d.message || ""), carried ? "From the Opportunity Scan:\n" + carried : "", extra].filter(Boolean).join("\n\n");

  let saved = false;
  if (env.DB) {
    // One person filling in two forms is one lead. An open lead on the same
    // address gets the message as a note rather than a second card.
    try {
      const db = d1Adapter(env.DB);
      const open = await db.get(
        `SELECT id FROM leads WHERE lower(email) = lower(?)
           AND stage NOT IN ('alumni','nofit','paused') ORDER BY created_at DESC LIMIT 1`, [email]);
      const id = open
        ? open.id
        : (await create(db, { name, business, email, website: d.website, phone: d.phone,
            source: form, message }, name || "web")).id;
      // A brand-new lead pings Kernel's phones; a second message from an open
      // lead is a note, and the email below already covers it.
      if (!open) await alertNewLead(db, env, id).catch((e) => console.error("lead alert failed", e.message));
      await addNote(db, { lead_id: id, kind: open ? "note" : "system",
        text: `${FORMS[form]} from ${PAGES[form]}:\n${message || "(no message)"}`, by: name || "web" });
      const visitor = visitorFromCookie(request.headers.get("cookie") || "");
      if (visitor) await attributeLead(db, id, visitor).catch(() => {});
      saved = true;
    } catch (err) {
      // The person filling in the form is not the one who should hear about
      // this: the email below still reaches hello@.
      console.error("inquiry lead failed", err.message);
    }
  }
  let emailed = false;
  if (env.RESEND_API_KEY && env.FROM_EMAIL && env.NOTIFY_EMAIL) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.FROM_EMAIL, to: [env.NOTIFY_EMAIL], reply_to: email, subject: `${FORMS[form]}: ${name}${business ? " (" + business + ")" : ""}`, text: `${name} <${email}>\n\n${message}\n\nIn Kernel HQ: ${(env.SITE_URL || "https://kernel-collective.com")}/hq/` }),
    }).catch(() => null);
    emailed = !!(r && r.ok);
  }
  if (!saved && !emailed) return json({ status: "error", message: "Something went wrong sending that." }, 500);
  return json({ status: "ok" });
}
export function onRequest() { return json({ status: "error", message: "Use POST." }, 405); }
