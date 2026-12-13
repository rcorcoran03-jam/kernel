// What Kernel has already built for clients, in plain words. The synthesis
// stage leans toward these back-office builds when the founder's own words
// support one, because they are proven and quick to adapt.
//
// Client names stay out of this list on purpose: briefs go to prospects, and
// a past client's build is described by what it does, not whose it is.
// Edit freely: each line is one capability a brief may offer as a "build".

export const KERNEL_BUILDS = [
  // Email and the inbox
  { name: "Inbox inside the back office", does: "Connects the business's Gmail so client threads sit next to the customer record; nothing leaves the inbox they already use." },
  { name: "In-thread reply drafting", does: "Drafts a reply inside the email thread from the customer's record and history; a person edits and sends it." },
  { name: "Records from email", does: "Turns an inquiry, order or request email into a structured record (customer, job, quote request) instead of retyping it." },
  { name: "Outbox with approval", does: "Every outgoing message waits in a queue for a person to approve, and is logged against the record once sent." },
  // Intake and pipeline
  { name: "Intake that becomes work", does: "One public form for every kind of inquiry that creates a tracked record and sends an instant receipt, with duplicates merged." },
  { name: "Pipeline board", does: "Every lead or job on one board with named stages, a next step, a due date and a running history." },
  { name: "Today view", does: "One screen of what needs a reply, what was promised and what is due next, worked out from the records." },
  { name: "Customer and family records", does: "Contacts, linked history and notes in one place, with sensitive details limited to the right people." },
  // Selling and money
  { name: "Quotes and estimates", does: "Priced options built from the record, with a margin check and frozen versions once sent." },
  { name: "Payments and deposits", does: "Online checkout, deposits, balance invoices, discounts and promo codes, all landing in one ledger." },
  { name: "Generated documents", does: "Proposals, invoices and purchase orders produced from the record in the business's own brand." },
  // Running the work
  { name: "Bookings and classes", does: "Bookable sessions with seat limits and a roster that fills itself from registrations." },
  { name: "Forms and waivers", does: "Versioned forms and signatures that are stored and can't be quietly changed later." },
  { name: "Day-of check-in", does: "A tablet board for check-in and pickup that keeps working without a connection." },
  { name: "Equipment and service history", does: "Installed equipment tracked on its own, with service tickets and history that outlive the original job." },
  { name: "Inventory and catalog", does: "Products and stock, with reservations so nothing is sold twice." },
  { name: "Client-editable site content", does: "The owner edits prices, copy and listings from the back office without calling anyone." },
  // Knowing how it's going
  { name: "AI call prep and follow-ups", does: "Before a call, a short prep from the record; after, a follow-up draft. Drafted, never sent on its own." },
  { name: "Outcome scorecard", does: "A baseline and monthly readings for each goal, so the owner sees what the work actually changed." },
  { name: "Private visit tracking", does: "Knows which pages led to an inquiry without third-party trackers." },
];

export function kernelBuildsText() {
  return KERNEL_BUILDS.map((b) => `- ${b.name}: ${b.does}`).join("\n");
}
