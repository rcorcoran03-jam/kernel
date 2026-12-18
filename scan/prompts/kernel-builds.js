// What Kernel has already built for clients, in plain words. The synthesis
// stage leans toward these back-office builds when the founder's own words
// support one, and the brief shows each with a screenshot from a real build.
//
// Client names stay out on purpose: briefs go to prospects, and a past
// client's build is described by what it does, not whose it is. Every
// screenshot uses invented demo data. Images live in deploy/assets/builds/.
// Edit freely: each entry is one capability a brief may offer as a "build".

export const KERNEL_BUILDS = [
  // Email and the inbox
  { id: "inbox", name: "In-thread reply drafting", does: "Drafts a reply inside the email thread from the customer's record and history; a person edits, approves and sends it.", points: ["Lives next to the Gmail you already use", "Nothing sends until a person approves it", "Every sent message is logged on the record"] },
  { id: "records-from-email", name: "Records from email", does: "Turns an inquiry, order or request email into a structured record instead of retyping it.", points: ["New senders become a lead in one click", "Known senders file to their record automatically", "Reply or dismiss straight from the list"] },
  // Intake and pipeline
  { id: "intake", name: "Intake that becomes work", does: "One public form for every kind of inquiry that creates a tracked record and sends an instant receipt, with duplicates merged.", points: ["What they told you, kept on the record", "Stage, next step and due date from day one", "A repeat inquiry joins the existing record"] },
  { id: "pipeline", name: "Pipeline board", does: "Every lead or job on one board with named stages, a next step, a due date and a running history.", points: ["Named stages that match how you sell", "Quoted value at a glance", "History that can't be quietly edited"] },
  { id: "today", name: "Today view", does: "One screen of what needs a reply, what was promised and what is due next, worked out from the records.", points: ["Answers 'what needs me' first", "Nothing to maintain by hand", "Flags what has gone quiet"] },
  { id: "records", name: "Customer and family records", does: "Contacts, linked history and notes in one place, with sensitive details limited to the right people.", points: ["Everyone linked to one household or account", "Sensitive notes visible only to the right roles", "A private link for families to update details"] },
  // Selling and money
  { id: "quotes", name: "Quotes and estimates", does: "Priced options built from the record, with a margin check and frozen versions once sent.", points: ["Estimate, stage and next step per job", "Versions frozen once sent", "Accepted quotes become the job"] },
  { id: "payments", name: "Invoices and payments", does: "Deposits, balance invoices and payment records in one ledger, with overdue amounts surfaced.", points: ["Deposit on acceptance, balance on completion", "Record a payment and the status follows", "CSV for the bookkeeper"] },
  { id: "daily-close", name: "Daily close and reconciliation", does: "The day's takings by channel, what has settled and what hasn't, with differences explained before the day is closed.", points: ["Card, cash, check and transfers in one view", "Differences need a reason before they close", "A reviewer signs off, and the record freezes"] },
  { id: "bills", name: "Bills with approval", does: "Supplier bills entered by one person and approved by another, with who approved what kept on record.", points: ["Front desk enters, owner approves", "Approved bills can't be quietly changed", "Due dates surface before they're late"] },
  { id: "month-end", name: "Month-end handoff", does: "A month-end checklist and one export for the accountant, with every difference explained.", points: ["See what's still outstanding", "Totals by category and day", "One file for the accountant"] },
  // Running the work
  { id: "bookings", name: "Bookings and classes", does: "Bookable sessions with seat limits and a roster that fills itself from registrations.", points: ["Seats, waitlist and drop-ins per session", "Expected and collected payments", "Forms still owed, at a glance"] },
  { id: "events", name: "Events and campaigns", does: "Events with seat capacity and the campaigns that fill them, with what each one actually brought in.", points: ["Seats reserved per event", "Campaign spend against consultations", "Schedule an evening in a minute"] },
  { id: "check-in", name: "Day-of check-in", does: "A tablet board for check-in, pickup and incidents that keeps working without a connection.", points: ["Allergies and notes at the door", "Headcounts and incident logs", "Keeps working offline"] },
  { id: "equipment", name: "Equipment and service history", does: "Installed equipment tracked on its own, with service tickets and coverage that outlive the original job.", points: ["Look up by serial, customer or street", "Coverage checked automatically", "Open service work in one list"] },
  { id: "inventory", name: "Inventory and catalog", does: "Products and stock as records, carried from the price list onto quotes, with reservations so nothing sells twice.", points: ["Model, SKU and reference price", "What's on the floor and in stock", "One click onto a quote"] },
  { id: "site-content", name: "Client-editable site content", does: "The owner edits hours, prices, copy and listings from one simple screen, with a live preview, without calling anyone.", points: ["Edit and publish with a live preview", "Website inquiries land as records", "Every change logged"] },
  { id: "roles", name: "Roles and permissions", does: "Owner, manager, staff and read-only roles, so each person sees and changes only what they should.", points: ["Clear yes and no per role", "Checked on the server, not just hidden", "Every change recorded with who made it"] },
  // Knowing how it's going
  { id: "ai-prep", name: "AI call prep and follow-ups", does: "Before a call, a short prep from the record; after, a follow-up draft. Drafted, never sent on its own.", points: ["Uses the record, the brief and recent notes", "Saved to the timeline for you to edit", "Nothing is sent automatically"] },
  { id: "analytics", name: "Dashboard and private tracking", does: "A dashboard of leads, proposals and conversion, with visit tracking that uses no third-party trackers.", points: ["Leads in play and open proposals", "Which pages led to an inquiry", "No third-party scripts"] },
  { id: "activity", name: "Change log", does: "Every change to settings and records kept with who made it, when, and what it was before.", points: ["Who, when, from and to", "Can't be edited after the fact", "Answers 'who changed that?' in seconds"] },
];

export const BUILD_IDS = KERNEL_BUILDS.map((b) => b.id);

export function kernelBuildsText() {
  return KERNEL_BUILDS.map((b) => `- ${b.id} | ${b.name}: ${b.does}`).join("\n");
}

/** What the brief carries for a matched build: enough to render without the catalog. */
export function buildProof(id) {
  const b = KERNEL_BUILDS.find((x) => x.id === id);
  return b ? { id: b.id, name: b.name, does: b.does, points: b.points, shot: `/assets/builds/${b.id}.webp` } : null;
}
