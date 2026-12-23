/* Kernel Lab: Opportunity Scan
   ------------------------------------------------------------------
   Today this page shows a SAMPLE brief for a fictional business.
   Visitor answers are never analyzed in the browser; they are only
   carried into the inquiry form.

   Live mode: the server function at /functions/api/scan.js runs the
   real scan (see scan/README.md). To switch this page to live mode:
   1. Finish the setup in scan/README.md and set SCAN_ENABLED=true there.
   2. Set SCAN_ENDPOINT below to "/api/scan".
   3. Paste your Turnstile site key (public, safe to include) below.
   API keys stay on the server. Never place them in this file. */
var SCAN_ENDPOINT = "/api/scan";       // "" = sample only. "/api/scan" = live.
var SCAN_STEP_ENDPOINT = "/api/scan-step";
var TURNSTILE_SITE_KEY = "0x4AAAAAAFrykI24AUmOXZml";  // public Cloudflare Turnstile site key

var SAMPLE_BRIEF = {
 "version": 2,
 "sample": true,
 "business": "Linden Family Medicine",
 "summary": "A two-clinician primary care practice with a busy front desk and a website that drifts out of date. We would start with three everyday jobs: closing each day while it is fresh, changing hours in one place, and drafting answers to the same few emails. You can try all three this week with tools you already have, and none of it touches patient information.",
 "notes": "Fictional practice. Every opportunity here works with totals, settings and routine email only; patient health information stays in the clinic's medical record system.",
 "opportunities": [
  {
   "id": "close",
   "top": true,
   "category": "Admin & Operations",
   "path": "start",
   "title": "Close each day as it happens, not at month end",
   "why": "Card, cash, check and insurer payments land on different days, so differences surface weeks later when nobody remembers why.",
   "prompted": [
    [
     "told",
     "The office manager reconciles the month in one long evening and some differences never get explained."
    ],
    [
     "hyp",
     "Card batches likely settle a day or two after the visit, which makes the daily total look wrong."
    ]
   ],
   "build": "A daily close screen: takings by channel, what has settled and what is still on its way, and a reason required for any difference before a reviewer signs off.",
   "experiment": "For two weeks, write down each day's expected total by channel and check it against what lands.",
   "try_now": {
    "steps": "Each evening, copy the day's totals by payment type into a shared spreadsheet next to what the bank shows, and ask an AI assistant to help you set it up.",
    "prompt": "I run the front desk at a small family medicine clinic. Help me set up a simple daily close spreadsheet. Columns: date, payment type (card, cash, check, insurer transfer), amount taken, fees, amount expected, date it settled, and a reason when the two differ. Add a formula that flags any day where expected and settled don't match. Keep it simple enough for a busy front desk. Our payment types are: [list yours]."
   },
   "value": [
    3,
    "Touches money every day, and you named the month-end evening directly."
   ],
   "complexity": [
    2,
    "No patient data needed; it works from totals."
   ],
   "tools": [
    [
     "QuickBooks",
     "have"
    ],
    [
     "Daily close",
     "build"
    ],
    [
     "Difference reasons",
     "write"
    ]
   ],
   "needs": [
    "Who reviews, and by when"
   ],
   "obstacles": [
    "Card batches that settle late make the first weeks noisy"
   ],
   "sources": [],
   "validate": [
    "How many channels you actually take",
    "Hours spent at month end today"
   ],
   "proof": {
    "id": "daily-close",
    "name": "Daily close and reconciliation",
    "does": "The day's takings by channel, what has settled and what hasn't, with differences explained before the day is closed.",
    "points": [
     "Card, cash, check and transfers in one view",
     "Differences need a reason before they close",
     "A reviewer signs off, and the record freezes"
    ],
    "shot": "/assets/builds/daily-close.webp"
   }
  },
  {
   "id": "hours",
   "top": true,
   "category": "Products & Offerings",
   "path": "start",
   "title": "Change hours and notices once, everywhere",
   "why": "Your hours appear on four pages and Google, and a closure notice means editing each one, so the site drifts out of date.",
   "prompted": [
    [
     "site",
     "Hours are listed on the home, contact and providers pages, and two of them disagree."
    ],
    [
     "told",
     "Patients still call about a flu clinic that ended last month."
    ]
   ],
   "build": "Front-desk settings for accepting new patients, hours, phone and a notice bar, published to every page and to Google's structured data at once, with a log of who changed what.",
   "experiment": "List every place your hours appear today, including Google, and time how long one change takes.",
   "try_now": {
    "steps": "List every place your hours and phone number appear, then ask an assistant to write one current version you can paste into each.",
    "prompt": "We are a small family medicine clinic. Here are our current hours, phone number and a notice we need to post: [paste hours, phone and notice]. Write: 1) a short hours block for our website, 2) a Google Business Profile update under 750 characters, 3) a one-line notice for the top of our site, and 4) a voicemail greeting under 30 seconds. Keep the tone warm and plain."
   },
   "value": [
    3,
    "Every patient sees it, and wrong hours cost calls."
   ],
   "complexity": [
    1,
    "Part of the new site build; no patient data involved."
   ],
   "tools": [
    [
     "Squarespace",
     "have"
    ],
    [
     "Settings page",
     "build"
    ],
    [
     "Notice wording",
     "write"
    ]
   ],
   "needs": [
    "One person who owns the notice bar"
   ],
   "obstacles": [
    "Old listings elsewhere keep the old hours"
   ],
   "sources": [],
   "validate": [
    "Which listings you control"
   ],
   "proof": {
    "id": "site-content",
    "name": "Client-editable site content",
    "does": "The owner edits hours, prices, copy and listings from one simple screen, with a live preview, without calling anyone.",
    "points": [
     "Edit and publish with a live preview",
     "Website inquiries land as records",
     "Every change logged"
    ],
    "shot": "/assets/builds/site-content.webp"
   }
  },
  {
   "id": "inbox",
   "top": true,
   "category": "Programs & Workflows",
   "path": "start",
   "title": "Draft replies to routine email inside the thread",
   "why": "Most messages to the front desk ask the same few things, and each reply is typed from scratch between phone calls.",
   "prompted": [
    [
     "told",
     "The front desk answers the same questions about new-patient forms, parking and hours every day."
    ],
    [
     "hyp",
     "Many of these could be answered from information already on the site."
    ]
   ],
   "build": "Reply drafts written inside the email thread from your own answers and the site's current settings; the front desk reads, edits and approves each one. No health details are stored in the drafts.",
   "experiment": "Tag a week of front-desk email by topic and count the five most common.",
   "try_now": {
    "steps": "Pick the five questions the front desk answers most and have an assistant draft a reply for each in your voice. Keep them in a shared document to start from.",
    "prompt": "I work at the front desk of a small family medicine clinic. Draft short, friendly email replies to these common questions: [paste 5 questions, with no patient names or health details]. Use these facts: [hours, phone, address, whether we are accepting new patients, what to bring to a first visit]. Each reply under 100 words, ending with how to reach us by phone. Mark anything you are unsure of with [check]."
   },
   "value": [
    2,
    "Saves minutes many times a day at the busiest desk."
   ],
   "complexity": [
    2,
    "Needs a clear line on what email may and may not contain."
   ],
   "tools": [
    [
     "Gmail",
     "have"
    ],
    [
     "Reply drafts",
     "build"
    ],
    [
     "Answer library",
     "write"
    ]
   ],
   "needs": [
    "A written list of approved answers"
   ],
   "obstacles": [
    "Messages that include health details must stay out"
   ],
   "sources": [],
   "validate": [
    "Share of email that is routine"
   ],
   "proof": {
    "id": "inbox",
    "name": "In-thread reply drafting",
    "does": "Drafts a reply inside the email thread from the customer's record and history; a person edits, approves and sends it.",
    "points": [
     "Lives next to the Gmail you already use",
     "Nothing sends until a person approves it",
     "Every sent message is logged on the record"
    ],
    "shot": "/assets/builds/inbox.webp"
   }
  },
  {
   "id": "bills",
   "top": false,
   "category": "Admin & Operations",
   "path": "build",
   "title": "Supplier bills entered by one person, approved by another",
   "why": "Bills arrive by mail and email and are paid when someone notices them, so late fees and double payments both happen.",
   "prompted": [
    [
     "told",
     "A linen invoice was paid twice last spring."
    ]
   ],
   "build": "A bills list where the front desk enters each bill and the owner approves it, with due dates surfaced and approved bills locked.",
   "experiment": "Keep one folder for every bill for a month and note who paid each.",
   "try_now": {
    "steps": "Keep one folder for every bill this month and a short list of who approved and paid each one. No AI needed yet.",
    "prompt": ""
   },
   "value": [
    2,
    "Fewer surprises, clearer cash."
   ],
   "complexity": [
    1,
    "Small, and separate from patient systems."
   ],
   "tools": [
    [
     "QuickBooks",
     "have"
    ],
    [
     "Bills with approval",
     "build"
    ]
   ],
   "needs": [
    "Who approves, and the limit"
   ],
   "obstacles": [
    "Bills that arrive only on paper"
   ],
   "sources": [],
   "validate": [
    "Bills per month"
   ],
   "proof": {
    "id": "bills",
    "name": "Bills with approval",
    "does": "Supplier bills entered by one person and approved by another, with who approved what kept on record.",
    "points": [
     "Front desk enters, owner approves",
     "Approved bills can't be quietly changed",
     "Due dates surface before they're late"
    ],
    "shot": "/assets/builds/bills.webp"
   }
  },
  {
   "id": "monthend",
   "top": false,
   "category": "Admin & Operations",
   "path": "diy",
   "title": "Hand the accountant one clean file each month",
   "why": "The accountant asks the same questions every month because differences and missing references are found too late.",
   "prompted": [
    [
     "told",
     "Our accountant spends the first week of each month emailing us questions."
    ]
   ],
   "build": "",
   "experiment": "Ask the accountant which three questions they ask most and what file would answer them.",
   "try_now": {
    "steps": "Ask your accountant what they ask for every month, then have an assistant turn that into a checklist.",
    "prompt": "Our accountant asks for these things every month: [paste their list or email]. Turn this into a month-end checklist for a small clinic front desk, in the order we should do them, with who is responsible for each step and what file or total each one produces. Add a final check that every difference between expected and received money has a reason written next to it."
   },
   "value": [
    2,
    "Shorter month ends and a happier accountant."
   ],
   "complexity": [
    1,
    "A checklist and a habit, built on the daily close."
   ],
   "tools": [
    [
     "Month-end checklist",
     "write"
    ]
   ],
   "needs": [
    "The accountant's preferred format"
   ],
   "obstacles": [
    "Depends on the daily close being used"
   ],
   "sources": [],
   "validate": [
    "The accountant's format"
   ],
   "proof": null
  },
  {
   "id": "roles",
   "top": false,
   "category": "Admin & Operations",
   "path": "build",
   "title": "Give each person exactly the access they need",
   "why": "Everyone shares one login to the website and payment tools, so there is no record of who changed what.",
   "prompted": [
    [
     "hyp",
     "Small practices often share logins; worth confirming."
    ]
   ],
   "build": "Owner, manager, front desk and read-only roles, checked on the server, with every change kept in a log that shows who, when and what it was before.",
   "experiment": "List every shared login and who uses it.",
   "try_now": {
    "steps": "List every shared login and who uses it, then ask an assistant to sort them into a simple access plan.",
    "prompt": "Here is a list of the logins our small clinic shares and who uses each one: [paste list, with no passwords]. Suggest a simple access plan with four levels: owner, manager, front desk, read-only. For each system, say which level each person needs and why, and list the shared logins we should replace with individual ones first."
   },
   "value": [
    2,
    "Safer, and answers 'who changed that?' in seconds."
   ],
   "complexity": [
    1,
    "Built in from day one."
   ],
   "tools": [
    [
     "Roles and permissions",
     "build"
    ],
    [
     "Change log",
     "build"
    ]
   ],
   "needs": [
    "Who should see money"
   ],
   "obstacles": [
    "Habit of sharing passwords"
   ],
   "sources": [],
   "validate": [
    "How many people need access"
   ],
   "proof": {
    "id": "roles",
    "name": "Roles and permissions",
    "does": "Owner, manager, staff and read-only roles, so each person sees and changes only what they should.",
    "points": [
     "Clear yes and no per role",
     "Checked on the server, not just hidden",
     "Every change recorded with who made it"
    ],
    "shot": "/assets/builds/roles.webp"
   }
  },
  {
   "id": "brand",
   "top": false,
   "category": "Products & Offerings",
   "path": "build",
   "title": "A rebrand that feels like the neighborhood clinic you are",
   "why": "The site looks like a template and does not say what makes a small, independent practice different from the systems nearby.",
   "prompted": [
    [
     "site",
     "The home page leads with stock photography and a generic tagline."
    ],
    [
     "peer",
     "A peer practice leads with its doctors' names and how long they have served the neighborhood."
    ]
   ],
   "build": "A brand and site refresh built around the practice's own story and landmarks, with a mark, palette and signage that carry from the website to the front desk.",
   "experiment": "Ask five long-time patients why they stay, in their own words.",
   "try_now": {
    "steps": "Ask five long-time patients why they stay, then have an assistant pull out the words they use.",
    "prompt": "Here are short notes from five conversations with long-time patients of our family clinic about why they keep coming back: [paste notes, with no names or health details]. Pull out the words and ideas they repeat, the three strongest reasons in their own language, and two short lines we could test on our website."
   },
   "value": [
    2,
    "Helps new patients choose you over a large system."
   ],
   "complexity": [
    2,
    "Needs decisions on name, mark and photography."
   ],
   "tools": [
    [
     "Squarespace",
     "have"
    ],
    [
     "Brand kit",
     "write"
    ],
    [
     "New site",
     "build"
    ]
   ],
   "needs": [
    "Photos of the real building and team"
   ],
   "obstacles": [
    "Changing signage takes longer than the site"
   ],
   "sources": [],
   "validate": [
    "What patients say about the practice"
   ],
   "proof": null
  },
  {
   "id": "prepare",
   "top": false,
   "category": "Products & Offerings",
   "path": "diy",
   "title": "A 'prepare for your visit' page that answers the calls before they happen",
   "why": "New patients call to ask what to bring, where to park and which forms to fill, which ties up the phone line.",
   "prompted": [
    [
     "told",
     "Most new-patient calls are about forms and parking."
    ],
    [
     "site",
     "There is no page about what to expect at a first visit."
    ]
   ],
   "build": "",
   "experiment": "Track the topic of every new-patient call for one week.",
   "try_now": {
    "steps": "Track the topic of every new-patient call for a week, then have an assistant draft a first-visit page from the list.",
    "prompt": "We are a small family medicine clinic. New patients most often ask about: [paste the topics you heard this week]. Draft a 'Your first visit' page: what to bring, parking, forms, how long it takes, and what happens in the room. Under 350 words, plain and reassuring, with [check] next to any fact we need to confirm."
   },
   "value": [
    2,
    "Fewer calls, calmer first visits."
   ],
   "complexity": [
    1,
    "Writing more than building."
   ],
   "tools": [
    [
     "Visit guide",
     "write"
    ]
   ],
   "needs": [
    "Final form list"
   ],
   "obstacles": [
    "Forms that change by insurer"
   ],
   "sources": [],
   "validate": [
    "Calls per week about forms"
   ],
   "proof": null
  }
 ],
 "foundations": [
  {
   "item": "A clear line on what the new tools may and may not hold",
   "for": "every build here"
  },
  {
   "item": "Who reviews the daily close, and by when",
   "for": "daily close, month end"
  },
  {
   "item": "A written list of approved answers",
   "for": "reply drafts"
  },
  {
   "item": "One person who owns hours and notices",
   "for": "settings, visit guide"
  }
 ],
 "pitfalls": [
  "Letting health details creep into email drafts or notes; design the boundary first.",
  "Automating replies before the approved answers are written down.",
  "Rebranding the site before the hours and phone settings are settled.",
  "Switching bookkeeping and the daily close in the same month."
 ],
 "inspiration": {
  "themes": [
   {
    "theme": "The doctors are the brand",
    "detail": "Both practices lead with their clinicians' names and years in the neighborhood.",
    "peers": [
     "Elm Street Family Practice",
     "Riverbend Primary Care"
    ],
    "opportunity": "brand"
   },
   {
    "theme": "Answers before the phone rings",
    "detail": "Each has a first-visit page that covers forms, parking and what to bring.",
    "peers": [
     "Riverbend Primary Care"
    ],
    "opportunity": "prepare"
   }
  ],
  "profiles": [
   {
    "name": "Elm Street Family Practice",
    "url": "",
    "origin": "named_by_founder",
    "moat": "Three decades in one neighborhood, and it says so on every page.",
    "offers": [
     [
      "Family medicine",
      "seen"
     ],
     [
      "Same-week appointments",
      "seen"
     ]
    ],
    "programs": [
     [
      "Annual wellness visits",
      "seen"
     ]
    ],
    "strategy": [
     [
      "Continuity with one doctor",
      "inferred"
     ]
    ],
    "sales_tools": [
     [
      "Accepting new patients badge",
      "seen"
     ]
    ],
    "tech_stack": [
     [
      "Patient portal link",
      "seen"
     ],
     [
      "WordPress",
      "inferred"
     ]
    ],
    "borrow": "Put 'accepting new patients' where nobody can miss it.",
    "stand_apart": "A warmer, more personal brand than theirs."
   },
   {
    "name": "Riverbend Primary Care",
    "url": "",
    "origin": "found_by_search",
    "moat": "A first visit that feels planned before you arrive.",
    "offers": [
     [
      "Primary care",
      "seen"
     ],
     [
      "Telehealth follow-ups",
      "seen"
     ]
    ],
    "programs": [
     [
      "New patient orientation",
      "seen"
     ]
    ],
    "strategy": [
     [
      "Reduce phone volume",
      "inferred"
     ]
    ],
    "sales_tools": [
     [
      "Prepare for your visit page",
      "seen"
     ]
    ],
    "tech_stack": [
     [
      "Online forms",
      "seen"
     ]
    ],
    "borrow": "A single page that answers first-visit questions.",
    "stand_apart": "Same-day human answers from a small front desk."
   }
  ]
 }
};

(function () {
  var EV = { site: ["ev-site", "On the website"], told: ["ev-told", "You told us"], peer: ["ev-peer", "Peer research"], hyp: ["ev-hyp", "Hypothesis"] };
  var LIVE = !!SCAN_ENDPOINT;
  var sampleHead = {};
  var CATS = ["Products & Offerings", "Programs & Workflows", "Admin & Operations"];
  var state = {}; // id -> { selected:bool, status:"" | "doing" | "irrelevant" }
  var brief = null;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function safeStore(key, val) { try { if (val === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, val); } catch (e) { return null; } }

  /* ---------- scan form ---------- */
  var form = document.getElementById("scan-form");
  var noSite = document.getElementById("scan-nosite");
  var siteField = document.getElementById("field-site");
  var describeField = document.getElementById("field-describe");
  var roomOther = document.getElementById("field-room-other");
  var status = document.getElementById("scan-status");
  var submitBtn = document.getElementById("scan-submit");
  ["brief-tag", "brief-title", "brief-intro", "brief-inputs", "brief-close"].forEach(function (id) { var n = document.getElementById(id); if (n) sampleHead[id] = n.innerHTML; });

  if (LIVE && form) {
    document.querySelectorAll(".live-only").forEach(function (n) { n.hidden = false; });
    var bt = document.getElementById("banner-text");
    if (bt) bt.innerHTML = "<strong>Your scan reads your public website and the businesses and category you name.</strong> It can&rsquo;t see how your business runs inside, so every point is labeled by where it came from, and anything we&rsquo;re guessing is labeled a hypothesis. Someone at Kernel reads every brief before it&rsquo;s emailed to you. <a href=\"/Scan\">See a sample brief</a> to see what the scan can produce.";
    if (submitBtn) submitBtn.textContent = "Run my scan";
    if (TURNSTILE_SITE_KEY) {
      var ts = document.createElement("script");
      ts.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=kernelTurnstile";
      ts.async = true; ts.defer = true;
      window.kernelTurnstile = function () { if (window.turnstile) window.turnstile.render("#scan-turnstile", { sitekey: TURNSTILE_SITE_KEY, theme: "light" }); };
      document.head.appendChild(ts);
    }
  }

  if (noSite) noSite.addEventListener("change", function () {
    var site = document.getElementById("scan-site");
    siteField.classList.toggle("is-off", noSite.checked);
    site.disabled = noSite.checked;
    if (noSite.checked) { site.value = ""; document.getElementById("scan-describe").focus(); }
  });
  if (form) form.addEventListener("change", function (e) {
    if (e.target.name === "room") roomOther.hidden = e.target.value !== "Other";
  });

  function admireValue() {
    if (!form) return "";
    var f = form.elements;
    return [f.admire.value.trim(), f.admire2 ? f.admire2.value.trim() : ""].filter(Boolean).join("\n");
  }

  function scanAnswers() {
    if (!form) return [];
    var f = form.elements, out = [];
    var site = f.website.value.trim();
    if (noSite.checked) out.push("No website yet");
    else if (site) out.push("Website: " + site);
    if (f.describe.value.trim()) out.push("In their words: " + f.describe.value.trim());
    var room = form.querySelector("input[name=room]:checked");
    if (room) out.push("More room for: " + (room.value === "Other" ? (f.room_other.value.trim() || "Something else") : room.value));
    if (f.stuck.value.trim()) out.push("Keeps slipping: " + f.stuck.value.trim());
    var adm = admireValue(); if (adm) out.push("Admires: " + adm.replace(/\n/g, "; "));
    if (f.operations.value.trim()) out.push("How it runs: " + f.operations.value.trim());
    if (f.tools.value.trim()) out.push("Tools: " + f.tools.value.trim());
    if (f.team.value.trim()) out.push("Who does the work: " + f.team.value.trim());
    return out;
  }

  function say(msg, bad) { status.textContent = msg; status.style.color = bad ? "#B3541E" : ""; }
  // After a failure, point at the inquiry form that already holds their answers.
  function sayFailed(msg) {
    say(msg, true);
    if (!updateCarry()) return;
    var go = document.createElement("a");
    go.href = "#inquiry"; go.textContent = "Send my answers to Kernel \u2193"; go.style.display = "block"; go.style.marginTop = ".5em";
    go.addEventListener("click", function (e) {
      e.preventDefault();
      document.getElementById("inquiry").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      var n = document.getElementById("inq-name"); if (n) n.focus({ preventScroll: true });
    });
    status.appendChild(go);
  }

  function runLive() {
    var f = form.elements;
    var payload = {
      website: noSite.checked ? "" : f.website.value.trim(), describe: f.describe.value.trim(),
      room: (form.querySelector("input[name=room]:checked") || {}).value || "", room_other: f.room_other.value.trim(),
      stuck: f.stuck.value.trim(), admire: admireValue(), operations: f.operations.value.trim(), tools: f.tools.value.trim(), team: f.team.value.trim(),
      location: f.location.value.trim(), allowDiscovery: f.allowDiscovery.checked,
      name: f.name.value.trim(), email: f.email.value.trim(), consent: f.consent.checked,
      turnstileToken: (form.querySelector("[name=cf-turnstile-response]") || {}).value || ""
    };
    if (!payload.stuck) { say("Tell us what keeps slipping first.", true); f.stuck.focus(); return; }
    if (!payload.website && !payload.describe) { say("Add your website, or describe your business.", true); return; }
    if (!payload.consent) { say("Please tick the box so we can read your public website.", true); f.consent.focus(); return; }
    safeStore("kernelScanAnswers", JSON.stringify(scanAnswers()));
    updateCarry();
    submitBtn.disabled = true; submitBtn.setAttribute("aria-busy", "true");
    var label = submitBtn.textContent; submitBtn.textContent = "Scanning\u2026";
    say("Your scan has started. This usually takes two to four minutes, so please keep this page open.");
    var prog = startProgress();
    var fail = "Your answers are saved in the Start a conversation form, so nothing is lost.";
    function done() { prog.stop(); submitBtn.textContent = label; submitBtn.disabled = false; submitBtn.removeAttribute("aria-busy"); if (window.turnstile) try { window.turnstile.reset("#scan-turnstile"); } catch (e) {} }
    function post(url, body) {
      return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return { status: "error", retry: true, message: "The scan stopped before it finished (error " + r.status + "). " + fail }; }); });
    }
    function finish(d) {
      if (d.status === "ready" && d.brief) { prog.stage("done"); say("Your brief is ready below. Treat it as a first draft: check each point against what you know."); showBrief(d.brief, payload); }
      else if (d.status === "queued") { prog.stage("done"); say(d.message || "Your scan is done. It's with Kernel for a quick review, and we'll email your brief."); }
      else if (d.status === "invalid") say((d.errors || ["Please check the form."]).join(" "), true);
      else sayFailed((d.message || "Something went wrong running the scan. " + fail) + (d.code ? " (code: " + d.code + ")" : ""));
      done();
    }
    function step(job, tries) {
      prog.stage(job.next);
      post(SCAN_STEP_ENDPOINT, { id: job.id, key: job.key }).then(function (d) {
        if (d.status === "running") { if (d.next === job.next) { setTimeout(function () { step(job, tries); }, 4000); return; } job.next = d.next; step(job, 0); return; }
        if (d.status === "error" && d.retry && tries < 2) { setTimeout(function () { step(job, tries + 1); }, 2500); return; }
        finish(d);
      }).catch(function () {
        if (tries < 2) { setTimeout(function () { step(job, tries + 1); }, 3000); return; }
        sayFailed("We lost the connection while the scan was running. If your phone locked or the page closed, that can stop it. " + fail); done();
      });
    }
    post(SCAN_ENDPOINT, payload).then(function (d) {
      if (d.status === "started") step({ id: d.id, key: d.key, next: d.next }, 0);
      else finish(d);
    }).catch(function () { sayFailed("We couldn't reach the scan. " + fail); done(); });
  }

  function startProgress() {
    var box = document.getElementById("scan-progress"), time = document.getElementById("sp-time");
    if (!box) return { stop: function () {}, stage: function () {} };
    var steps = Array.prototype.slice.call(box.querySelectorAll(".sp-steps li"));
    var order = steps.map(function (li) { return li.dataset.stage; });
    var t0 = Date.now();
    box.hidden = false;
    box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    function tick() { var s = Math.floor((Date.now() - t0) / 1000); time.textContent = Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
    tick(); var iv = setInterval(tick, 1000);
    return {
      stage: function (name) {
        var at = name === "done" ? order.length : order.indexOf(name);
        steps.forEach(function (li, i) { li.classList.toggle("is-done", i < at); li.classList.toggle("is-now", i === at); });
      },
      stop: function () { clearInterval(iv); setTimeout(function () { box.hidden = true; }, 1200); }
    };
  }

  if (form) form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (LIVE) { runLive(); return; }
    var a = scanAnswers();
    if (!a.length) { status.textContent = "Add at least one answer first, such as what keeps slipping."; status.style.color = "#B3541E"; form.elements.stuck.focus(); return; }
    safeStore("kernelScanAnswers", JSON.stringify(a));
    updateCarry();
    status.style.color = "";
    status.textContent = "Saved. Your answers are added to the conversation form at the bottom of this page. They have not been analyzed.";
  });

  var showSample = document.getElementById("show-sample");
  if (showSample) showSample.addEventListener("click", function (e) {
    e.preventDefault();
    if (window.kernelExampleTab) window.kernelExampleTab("tab-sample");
    var ex = document.getElementById("examples");
    if (ex) ex.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  });

  /* ---------- sample brief (Examples tab) and live brief: shared compact renderer ---------- */
  function renderSample() {
    var root = document.getElementById("sb-root");
    if (!root || !window.KernelBrief) return;
    window.KernelBrief.render(root, SAMPLE_BRIEF, {
      sample: true, idPrefix: "sb", cta: ["Run your own scan", form ? "#scan-form" : "/Lab#scan-form"],
      input: { website: "lindenfamilymedicine.example (fictional)", room: "Time with patients", stuck: "Reconciling the month in one long evening, keeping hours right on the website, answering the same front-desk emails." }
    });
  }
  renderSample();

  function showBrief(data, payload) {
    brief = data; state = {};
    var root = document.getElementById("brief-root");
    window.KernelBrief.render(root, data, {
      input: payload || {}, selectable: true, idPrefix: "live", cta: ["Book the follow\u2011up call", "#inquiry"],
      date: new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }),
      onSelect: function (o, on) { state[o.id] = { selected: on }; updateCount(); updateCarry(); }
    });
    var b = document.getElementById("brief"); b.hidden = false; b.focus({ preventScroll: true });
    b.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    updateCount();
  }

  function selectedOpps() { return brief ? brief.opportunities.filter(function (o) { return state[o.id] && state[o.id].selected; }) : []; }
  function updateCount() {
    var n = selectedOpps().length;
    document.getElementById("sel-count").textContent = n + " selected";
    document.getElementById("carry").setAttribute("aria-disabled", n ? "false" : "true");
  }

  /* ---------- carry into inquiry ---------- */
  var carryField = document.getElementById("carry-field"), carryBox = document.getElementById("inq-carry");
  function updateCarry() {
    var lines = [];
    var a = []; try { a = JSON.parse(safeStore("kernelScanAnswers") || "[]"); } catch (e) {}
    if (a.length) { lines.push("My answers (not yet analyzed):"); a.forEach(function (x) { lines.push("- " + x); }); }
    var sel = selectedOpps();
    if (sel.length) {
      if (lines.length) lines.push("");
      lines.push(brief && brief.sample ? "Ideas from the sample brief that resonated (sample for a fictional business):" : "Opportunities from my brief that resonated:");
      sel.forEach(function (o) { lines.push("- " + o.title + " [" + o.category + "]"); });
    }
    if (!lines.length) return false;
    carryBox.value = lines.join("\n");
    carryField.hidden = false;
    return true;
  }
  var _carry = document.getElementById("carry"); if (_carry) _carry.addEventListener("click", function () {
    if (!selectedOpps().length) { document.getElementById("sel-count").textContent = "Select at least one idea first"; return; }
    updateCarry();
    document.getElementById("inquiry").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    document.getElementById("inq-name").focus({ preventScroll: true });
  });
  updateCarry();

  /* ---------- keep a copy ---------- */
  var _download_brief = document.getElementById("download-brief"); if (_download_brief) _download_brief.addEventListener("click", function () {
    if (!brief) return;
    var blob = new Blob([window.KernelBrief.toText(brief)], { type: "text/plain" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "kernel-opportunity-brief.txt";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });
  var _print_brief = document.getElementById("print-brief"); if (_print_brief) _print_brief.addEventListener("click", function () {
    var closed = Array.prototype.slice.call(document.querySelectorAll("#brief .kb-item:not([open])"));
    closed.forEach(function (d) { d.open = true; });
    window.print();
    closed.forEach(function (d) { d.open = false; });
  });

  /* ---------- honest send hint ---------- */
  if (typeof FORM_ENDPOINT !== "undefined" && FORM_ENDPOINT) {
    var hints = document.querySelectorAll(".inq > .field-hint");
    hints.forEach(function (h) { h.textContent = "We reply within 2 to 3 business days."; });
  }
})();

/* Example builds: accessible tabs */
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll('#examples [role=tab]'));
  if (!tabs.length) return;
  function select(t, focus) {
    tabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
    });
    var ex = document.getElementById('examples'); if (ex) ex.setAttribute('data-tab', t.id);
    if (focus) t.focus();
  }
  window.kernelExampleTab = function (id) { var t = document.getElementById(id); if (t) select(t); };
  select(tabs.filter(function (x) { return x.getAttribute('aria-selected') === 'true'; })[0] || tabs[0]);
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { select(t); });
    t.addEventListener('keydown', function (e) {
      var k = e.key, n = null;
      if (k === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
      else if (k === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (k === 'Home') n = tabs[0];
      else if (k === 'End') n = tabs[tabs.length - 1];
      if (n) { e.preventDefault(); select(n, true); }
    });
  });
})();

/* ---------- Lab nav: show once the hero has scrolled away; mark the section in view ---------- */
(function () {
  var nav = document.getElementById("labnav"), hero = document.getElementById("intro");
  if (!nav || !hero) return;
  var ticking = false;
  function update() {
    ticking = false;
    var on = hero.getBoundingClientRect().bottom < 80;
    if (on !== nav.classList.contains("is-on")) {
      nav.classList.toggle("is-on", on);
      if (on) nav.removeAttribute("inert"); else nav.setAttribute("inert", "");
    }
  }
  window.addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  window.addEventListener("resize", update);
  update();

  var links = {};
  nav.querySelectorAll("a.sec").forEach(function (a) { links[a.getAttribute("href").slice(1)] = a; });
  if (!("IntersectionObserver" in window)) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var a = links[e.target.id]; if (!a) return;
      if (e.isIntersecting) {
        Object.keys(links).forEach(function (k) { links[k].classList.remove("is-here"); links[k].removeAttribute("aria-current"); });
        a.classList.add("is-here"); a.setAttribute("aria-current", "true");
      }
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  Object.keys(links).forEach(function (id) { var s = document.getElementById(id); if (s) io.observe(s); });
})();

/* ---------- Selected work: case-study tabs + collapsible detail ---------- */
(function () {
  var sec = document.getElementById("work");
  if (!sec) return;
  var list = sec.querySelector(".work-tabs");
  var tabs = list ? Array.prototype.slice.call(list.querySelectorAll("[role=tab]")) : [];
  var nextBar = null;
  if (tabs.length) {
    list.hidden = false;
    document.documentElement.classList.add("js-work");
    function select(t, focus) {
      tabs.forEach(function (x) {
        var on = x === t, p = document.getElementById(x.getAttribute("aria-controls"));
        x.setAttribute("aria-selected", on ? "true" : "false");
        x.tabIndex = on ? 0 : -1;
        if (p) p.hidden = !on;
      });
      if (focus) t.focus();
      if (nextBar) paintNext(t);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t); });
      t.addEventListener("keydown", function (e) {
        var n = null, k = e.key;
        if (k === "ArrowRight") n = tabs[(i + 1) % tabs.length];
        else if (k === "ArrowLeft") n = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (k === "Home") n = tabs[0];
        else if (k === "End") n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    // A "next case" bar under the open case, so someone scrolling through one case finds the other.
    nextBar = document.createElement("button");
    nextBar.type = "button"; nextBar.className = "work-next";
    var lastPanel = document.getElementById(tabs[tabs.length - 1].getAttribute("aria-controls"));
    if (lastPanel) lastPanel.parentNode.insertBefore(nextBar, lastPanel.nextSibling);
    function paintNext(cur) {
      var i = tabs.indexOf(cur), nx = tabs[(i + 1) % tabs.length];
      var name = nx.querySelector(".wt-name"), kind = nx.querySelector(".wt-kind"), num = nx.querySelector(".wt-num");
      nextBar.innerHTML = '<span class="wn-k">' + (i + 1 < tabs.length ? "Next case" : "Back to") + '</span><span class="wn-n">' + (num ? num.textContent + " &middot; " : "") + (name ? name.textContent : "") + '</span>' + (kind ? '<span class="wn-d">' + kind.textContent + '</span>' : "") + '<span class="wn-a" aria-hidden="true">&rarr;</span>';
      nextBar.onclick = function () { select(nx); list.scrollIntoView({ behavior: "smooth", block: "start" }); };
    }
    select(tabs[0]);
  }
  // detail is open on wide screens, collapsed on small ones
  var mq = window.matchMedia("(min-width: 861px)");
  var more = Array.prototype.slice.call(sec.querySelectorAll("details[data-desktop-open]"));
  function sync() { more.forEach(function (d) { d.open = mq.matches; }); }
  sync();
  if (mq.addEventListener) mq.addEventListener("change", sync); else if (mq.addListener) mq.addListener(sync);
})();

/* ---------- How we build (principles): explanations open on wide screens, tucked away on phones ---------- */
(function () {
  var ds = Array.prototype.slice.call(document.querySelectorAll("#principles details[data-desktop-open]"));
  if (!ds.length) return;
  var mq = window.matchMedia("(min-width: 721px)");
  function sync() { ds.forEach(function (d) { d.open = mq.matches; }); }
  sync();
  if (mq.addEventListener) mq.addEventListener("change", sync); else if (mq.addListener) mq.addListener(sync);
})();

/* ---------- The class: "Hear about the next class" prefills the inquiry ---------- */
(function () {
  var a = document.querySelector("[data-class-interest]");
  if (!a) return;
  a.addEventListener("click", function () {
    var form = document.querySelector("#inquiry form"); if (!form) return;
    var msg = form.querySelector("[name=message]");
    if (msg && !msg.value.trim()) msg.value = "I'd like to hear about the next Your Friendly Neighborhood AI Guy class.";
    if (!form.querySelector("[name=interest]")) { var h = document.createElement("input"); h.type = "hidden"; h.name = "interest"; h.value = "Class"; form.appendChild(h); }
  });
})();

/* ---------- Opportunity Scan: starts small, opens into the full form once someone begins ---------- */
(function () {
  var sec = document.getElementById("scan"), form = document.getElementById("scan-form");
  var begin = document.getElementById("scan-begin"), site = document.getElementById("scan-site");
  if (!sec || !form || !begin) return;
  sec.classList.add("is-compact");
  begin.hidden = false;
  function open(focusNext) {
    if (!sec.classList.contains("is-compact")) return;
    sec.classList.remove("is-compact");
    begin.setAttribute("aria-expanded", "true");
    if (focusNext) {
      var f = site && !site.value.trim() && !site.disabled ? site : document.getElementById("scan-describe");
      if (f) f.focus();
    }
  }
  begin.addEventListener("click", function () { open(true); });
  if (site) site.addEventListener("input", function () { if (site.value.trim()) open(false); });
  site && site.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); open(true); } });
  // capture phase, so the form is open before "no website yet" moves focus into it
  form.addEventListener("change", function (e) { if (e.target.id === "scan-nosite") open(false); }, true);
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="#scan-form"]');
    if (a) open(false);
  });
  if (location.hash === "#scan-form") open(false);
})();


/* ---------- Learn more: links into a closed row open it ---------- */
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll(".learn-row"));
  if (!rows.length) return;
  function reveal(id, scroll) {
    var t = id && document.getElementById(id);
    if (!t) return false;
    var row = t.closest(".learn-row");
    if (!row) return false;
    if (!row.open) row.open = true;
    if (scroll) t.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    return true;
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    if (reveal(a.getAttribute("href").slice(1), true)) e.preventDefault();
  });
  window.addEventListener("hashchange", function () { reveal(location.hash.slice(1), true); });
  if (location.hash) reveal(location.hash.slice(1), true);
})();

/* ---------- The labyrinth game: opens over the hero from the small icon; fetched on first use ---------- */
(function () {
  var box = document.getElementById("maze"), icon = document.querySelector(".mz-open"), hero = document.getElementById("intro");
  if (!box || !icon || !hero) return;
  var close = box.querySelector(".mz-x"), asked = false;
  function load() {
    if (asked) return;
    asked = true;
    var s = document.createElement("script");
    s.src = "maze.js?v=20261223h";
    s.onload = function () { window.KernelMaze.start(box); };
    s.onerror = function () { asked = false; s.remove(); };
    document.head.appendChild(s);
  }
  function set(open) {
    if (open === !box.hidden) return;
    box.hidden = !open; hero.inert = open;
    icon.setAttribute("aria-expanded", String(open));
    box.dispatchEvent(new Event("toggle"));
    if (open) { load(); box.querySelector(".mz-go").focus({ preventScroll: true }); }
    else icon.focus({ preventScroll: true });
  }
  icon.addEventListener("click", function () { set(true); });
  close.addEventListener("click", function () { set(false); });
  // Escape pauses a running game first (maze.js); pressed again, it closes
  box.addEventListener("keydown", function (e) { if (e.key === "Escape" && !e.defaultPrevented) set(false); });
  function fromHash() { if (location.hash === "#maze") { set(true); box.scrollIntoView(); } }
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();

/* ---------- Four games in one panel: tabs above the labyrinth, "Let it roll", and two games we built for clients.
   Each is fetched the first time its tab is picked. The client games live in games/, one page each, in a frame ---------- */
(function () {
  var box = document.getElementById("maze"), first = box && box.querySelector(".mz-in"), icon = document.querySelector(".mz-open");
  if (!first || !icon) return;
  var LINE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">';
  var CLIENTS = [
    { id: "flight-deck", name: "Flight Deck", src: "games/flight-deck/",
      note: "Flight Deck is the back office we built for an aviation parts team. This game is tucked inside it, for a break between&nbsp;quotes." },
    { id: "rally", name: "Night Garden Rally", src: "games/rally/",
      note: 'We made this race for <a href="https://lunisaarts.com/feral" target="_blank" rel="noopener">Feral Art Studio<span class="sr-only"> (opens in a new tab)</span></a> and <a href="https://lunisaarts.com" target="_blank" rel="noopener">Lunisa Arts<span class="sr-only"> (opens in a new tab)</span></a>. The track runs through the Feral painting and lands at&nbsp;camp.' }
  ];
  var room = document.createElement("div"), bar = document.createElement("div"), game = null, asked = false, now = 0;
  room.className = "wrap kr-room"; room.hidden = true;
  bar.className = "mz-pick"; bar.setAttribute("role", "tablist"); bar.setAttribute("aria-label", "Choose a game");
  function pic(c) { return '<img src="' + c.src + 'icon.svg" width="24" height="24" alt="">'; }
  bar.innerHTML = '<button type="button">' + LINE + '<path d="M12 21a9 9 0 1 1 6.4-2.6M12 17a5 5 0 1 1 3.6-1.5M12 12v9"/></svg><span>The labyrinth</span></button>' +
    '<button type="button">' + LINE + '<path d="M18.4 18.4a9 9 0 1 1 2.4-4.4" stroke-width="2.6"/></svg><span>Let it roll</span></button>' +
    CLIENTS.map(function (c) { return '<button type="button">' + pic(c) + "<span>" + c.name + "</span></button>"; }).join("");
  box.insertBefore(bar, box.firstChild); box.appendChild(room);
  var tabs = [].slice.call(bar.children), rooms = [first, room];

  /* the client games */
  CLIENTS.forEach(function (c) {
    var el = document.createElement("div"), frame = null, seen = true;
    el.className = "wrap gm-room"; el.hidden = true;
    el.innerHTML = '<div class="gm-stage"></div><div class="gm-foot"><p>' + c.note + '</p><p class="gm-by">Built by <img src="assets/kernel-lab-wordmark-brass.svg" alt="Kernel Lab"></p></div>';
    var stage = el.firstChild;
    function tell() {   // out of sight, the game pauses and stops drawing
      var w = frame && frame.contentWindow, on = !el.hidden && !box.hidden && seen;
      if (w && w.labPause) { if (on) w.labResume(); else w.labPause(); }
    }
    c.show = function () {
      if (!frame) {
        frame = document.createElement("iframe");
        frame.title = c.name + ", a game"; frame.allow = "autoplay; gamepad"; frame.src = c.src;
        frame.addEventListener("load", function () { tell(); edges(); });
        frame.addEventListener("round", function (e) { c.playing = e.detail; fill(); });
        frame.addEventListener("leave", function () { box.querySelector(".mz-x").click(); });
        stage.appendChild(frame);
      }
      tell();
    };
    c.tell = tell; c.frame = function () { return frame; };
    if ("IntersectionObserver" in window) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; tell(); }).observe(stage);
    box.appendChild(el); rooms.push(el);
  });

  function load() {
    if (asked) return;
    asked = true;
    var css = document.createElement("link"), s = document.createElement("script");
    css.rel = "stylesheet"; css.href = "runner.css?v=20261223z";
    s.src = "runner.js?v=20261223x";
    function fail() { asked = false; css.remove(); s.remove(); choose(0); }
    css.onerror = s.onerror = fail;
    // both files first, so the game never shows unstyled
    css.onload = function () { document.head.appendChild(s); };
    s.onload = function () { game = window.KernelRunner.mount(room); game.ready.then(function () { if (!room.hidden && !box.hidden && !bar.contains(document.activeElement)) ready(); }); };
    document.head.appendChild(css);
  }
  function ready() { var go = room.querySelector("[data-kr=go]"); if (go) go.focus({ preventScroll: true }); }
  function mark() { tabs.forEach(function (t, i) { t.setAttribute("aria-selected", String(i === now)); t.tabIndex = i === now ? 0 : -1; }); }
  tabs.forEach(function (t, i) {
    t.id = "mz-tab-" + i; t.setAttribute("role", "tab");
    rooms[i].id = "mz-room-" + i; rooms[i].setAttribute("role", "tabpanel"); rooms[i].setAttribute("aria-labelledby", t.id); t.setAttribute("aria-controls", rooms[i].id);
    t.addEventListener("click", function () { choose(i); });
  });
  bar.addEventListener("keydown", function (e) {
    var to = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); choose((to + tabs.length) % tabs.length); tabs[now].focus({ preventScroll: true });
  });
  function choose(i) {
    if (i === now) return;
    if (now === 0) { var p = box.querySelector(".mz-pause"); if (p && !p.hidden) p.click(); }
    if (now === 1 && game) game.pause();
    now = i; mark();
    rooms.forEach(function (r, k) { r.hidden = k !== i; });
    CLIENTS.forEach(function (c) { c.tell(); });
    if (i === 0) box.dispatchEvent(new Event("toggle"));   // the labyrinth measures itself again when it is back
    else if (i === 1) load();
    else CLIENTS[i - 2].show();
  }
  mark();

  /* a phone on its side: the panel takes the whole screen, and the tabs step aside while a round is on */
  var side = window.matchMedia("(orientation: landscape) and (max-height: 480px) and (pointer: coarse)"), view = document.querySelector("meta[name=viewport]"), plain = view.content, shape = "";
  function playing() {
    if (now > 1) return !!CLIENTS[now - 2].playing;
    var over = rooms[now].querySelector(now ? ".kr-over" : ".mz-over");
    return !!over && over.hidden;
  }
  function edges() {   // how much of each side the camera cutout covers, for the games in frames
    // Chrome on iPhone keeps the page clear of the cutout itself, yet still reports it: don't step aside twice
    box.classList.toggle("is-clear", Math.max(screen.width, screen.height) - window.innerWidth > 40);
    var s = getComputedStyle(box), l = parseFloat(s.getPropertyValue("scroll-padding-left")) || 0, r = parseFloat(s.getPropertyValue("scroll-padding-right")) || 0;
    CLIENTS.forEach(function (c) { var f = c.frame(), w = f && f.contentWindow; if (w && w.labEdges) w.labEdges(l, r); });
  }
  function fill() {
    var full = side.matches && !box.hidden, was = shape;
    shape = full ? playing() ? "round" : "rest" : "";
    if (shape === was) return;
    box.classList.toggle("is-full", full); box.classList.toggle("is-round", shape === "round");
    document.documentElement.classList.toggle("has-game", full);
    view.content = full ? plain + ", viewport-fit=cover" : plain;
    if (was && !full && !box.hidden) box.scrollIntoView();
    edges(); window.dispatchEvent(new Event("resize"));   // the labyrinth measures itself again
  }
  new MutationObserver(fill).observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
  side.addEventListener("change", fill);
  window.addEventListener("resize", function () { if (shape) edges(); });

  box.addEventListener("toggle", function () {
    if (box.hidden && game) game.pause();
    CLIENTS.forEach(function (c) { c.tell(); });
  });
  function fromHash() {
    var i = ["#maze", "#roll"].concat(CLIENTS.map(function (c) { return "#" + c.id; })).indexOf(location.hash);
    if (i < 0) return;
    if (box.hidden) icon.click();
    choose(i); box.scrollIntoView();
  }
  window.addEventListener("hashchange", fromHash);
  fromHash();

  /* a game shown in the client work: its buttons open the panel, and closing it brings you back there */
  var back = null;
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-play]");
    if (!b) return;
    if (box.hidden) icon.click();
    back = b; choose(["maze", "roll"].concat(CLIENTS.map(function (c) { return c.id; })).indexOf(b.dataset.play));
    box.scrollIntoView({ behavior: "instant" });
    tabs[now].focus({ preventScroll: true });
  });
  box.addEventListener("toggle", function () {
    if (!box.hidden || !back) return;
    var b = back; back = null;
    setTimeout(function () { b.scrollIntoView({ behavior: "instant", block: "center" }); b.focus({ preventScroll: true }); }, 0);
  });
})();

/* ---------- Links to a spot on this page (Lab#play, Lab#work): go there once, then take the spot out of the
   address, so a reload or a saved tab doesn't keep jumping back to it.
   The game links (Lab#roll) stay, so a Home Screen icon can open a game ---------- */
(function () {
  var moved = false;
  function clear() { var t = document.getElementById(location.hash.slice(1)); if (t && t.id !== "maze") history.replaceState(history.state, "", location.pathname + location.search); }
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach(function (n) { window.addEventListener(n, function () { moved = true; }, { once: true, passive: true }); });
  // arriving, no long glide down the page: it would still be running when the pictures and fonts settle
  var root = document.documentElement;
  function land() {
    var spot = document.getElementById(location.hash.slice(1));
    if (spot && !moved && spot.getClientRects().length) spot.scrollIntoView({ behavior: "instant", block: "start" });
  }
  if (location.hash) {
    root.style.scrollBehavior = "auto";
    window.addEventListener("load", function () {
      (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
        land();
        setTimeout(function () { land(); clear(); root.style.scrollBehavior = ""; }, 250);   // once more, now that the page has its final height
      });
    });
  }
  window.addEventListener("hashchange", function () { setTimeout(clear, 1200); });
})();
