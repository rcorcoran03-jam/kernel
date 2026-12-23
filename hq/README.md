# Kernel HQ · the back office behind /hq

`deploy/hq/index.html` was already a complete board calling `/api/hq`. This is
what answers it: D1 schema, derived views, the shared router, and the Pages
Function. The front end was not changed.

```
hq/migrations/0001_hq.sql        tables, invariants, stage reference data
hq/migrations/0002_hq_derived.sql v_lead_state, v_attention
hq/lib/router.js                 /api/hq — auth, then the five actions
hq/lib/access.js                 Cloudflare Access, with per-reason answers
hq/lib/leads.js                  board, drawer, create, update
hq/lib/proposals.js              scoring, totals, the revision rule
hq/lib/scorecard.js              outcome measurement: targets, readings, review
hq/lib/brief.js                  tokenised brief links, sending, opens
hq/lib/intake.js                 a finished scan becomes a lead
hq/lib/ai.js                     call prep and follow-up drafts via scan/lib/claude.js
hq/lib/mail-sync.js              connect the mailbox, pull what arrived
hq/lib/mail-transport.js         the Gmail seam (history, metadata, send)
hq/lib/mail-outbox.js            draft, approve, deliver, with retries
hq/lib/mail-compose.js           the RFC 5322 message, threaded
hq/lib/mail-guards.js            is this a person or a machine
hq/lib/mail-scan.js              what a message asks for, for sorting triage
hq/lib/google-oauth.js           copied from Flight Deck
hq/lib/secrets.js                copied from Flight Deck — encryption at rest
hq/lib/patterns.js               the pattern registry
hq/lib/demo-watch.js             who opened which demo, from Access logs
hq/lib/track.js                  the visit beacon and the funnel
hq/lib/events.js                 append-only log, idempotent
hq/lib/webpush.js                Web Push (VAPID + aes128gcm) on WebCrypto, no dependencies
hq/lib/pushover.js               Pushover alerts (high or emergency priority), no dependencies
hq/lib/push.js                   push subscriptions, new-lead alerts
hq/lib/reminders.js              morning brief and follow-ups-due alerts
hq/lib/db.js                     node:sqlite and D1 behind one interface
hq/server.mjs                    local dev: API + the real board from ../deploy
hq/test/api.mjs                  65 checks
hq/test/intake.mjs               40 more, scan → lead → link → page
hq/test/mail.mjs                 98 more, the hello@ sync against a fake Google, and triage
hq/test/insight.mjs              60 more, registry, Demo Watch, funnel
hq/test/scorecard.mjs            62 more, the agreement frozen, the readings outside it
hq/test/outbox.mjs               73 more, composing, the approval gate, sending
hq/test/push.mjs                 48 more, VAPID, encryption, subscriptions, lead alerts
deploy/hq/sw.js                  service worker: shows alerts, caches nothing
deploy/hq/alerts.js              KernelPush, the browser half (reusable)
deploy/hq/manifest.webmanifest   installs HQ as "Kernel HQ"
functions/api/hq.js              the Pages entry point
functions/api/brief.js           the public brief page's endpoint
functions/api/hq/oauth.js        where Google's redirect lands
functions/api/hq/sync.js         pull the mailbox now (bearer token or Access)
functions/api/track.js           the public visit beacon
deploy/assets/track.js           the one script tag a measured page needs
```

## Run it

```sh
HQ_ALLOW_UNGUARDED=true HQ_DEV_USER=you@kernel-collective.com npm run dev:hq
# http://localhost:8787/hq/  — the real board against seeded demo leads
npm run test:hq
```

Access is bypassed locally **only** when both of those variables are set. The
dev database is created in your temp directory, not in the repo; point `HQ_DB`
somewhere else if you'd rather keep it. New migrations are applied to an
existing dev database on start, and `hq/seed/briefs/*.json` stands in for the
`SCAN_KV` binding so `/brief.html?id=hp-002` renders locally.

## The rule this follows

No field a human has to remember to update. There is no `updated_at` column,
no stale "last contact", no stored "furthest stage":

- **updated_at** is the latest of the lead's own creation, its newest note, its
  newest event and its newest message.
- **furthest stage** comes from the `stage.set` log, so parking a lead in Paused
  doesn't erase that it once signed.
- **days quiet / awaiting reply** come from the mail tables once the hello@ sync
  is wired; until then they fall back to note and event activity.
- **proposal money** is computed from the proposal body, not stored as a number
  someone keeps in step.

Stage *is* stored, and that's consistent rather than an exception: dragging a
card is the act itself, not a memory of one.

Two invariants the database enforces rather than trusting the code:

- `events` cannot be updated or deleted, and `(source, source_key)` is unique.
  A replayed sync or a double-clicked button writes once.
- An approved document version is immutable, and `dv_one_draft` allows one open
  draft per document. The board posts the whole proposal and knows nothing
  about versions: saving writes the draft, setting its status to anything but
  `draft` approves it, and the next edit opens a fresh draft copied forward.
  Flight Deck's quote-revision rule, applied to proposals.

## Deploy

```sh
npx wrangler d1 create kernel-hq            # paste the id into wrangler.toml
npx wrangler d1 migrations apply DB --remote
# the directory comes from migrations_dir in wrangler.toml; wrangler 4
# has no --migrations-dir flag and rejects it
npx wrangler pages deploy                   # the site deploy already covers functions/
```

Then the Access application. It must cover **`/hq*` and `/api/hq`** on the
production hostname *and* on `*.kernel.pages.dev`, or a preview deployment is
an open door to the client ledger. Set `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` and
`ACCESS_EMAILS` in the Pages settings; until all three are present the API
answers 401 with reason `not_configured`, which the board explains on screen.

The scan already supplies `SCAN_KV`, `RESEND_API_KEY`, `FROM_EMAIL`,
`NOTIFY_EMAIL` and `ANTHROPIC_API_KEY`; HQ reuses all five rather than adding
its own. `HQ_MODEL` is optional and falls back to `SCAN_MODEL`.

## Leads from the scan

`functions/api/scan.js` now writes a lead after it stores the brief: source
`scan`, the `brief_id`, and `brief_status = 'pending'`, which is what puts
"Brief to review" on the board. It is idempotent on `brief_id` (unique index),
so a retried submission cannot produce a second card, and the whole call is
wrapped — **the scan never fails because HQ is unavailable.** A missed lead can
be added by hand; a founder who loses their brief cannot.

The business name comes from `brief.business`, because the scan's input has no
business field — only a website. Their own answers (what they want more room
for, what keeps slipping, who they admire, tools, team) land in the drawer.

## The brief link

`deploy/brief.html` was already calling `/api/brief?id=…&t=…`, and nothing
answered it. Now:

- **Send brief** mints a 32-byte token, stores only its SHA-256 hash, and
  emails a short note with a link to the brief page. The brief is read on the
  page rather than pasted into the mail: it reads better, prints to PDF, and
  the link tells you when it was opened.
- Issuing a new link revokes the previous one, so a forwarded old link dies.
- Links expire after 30 days, matching the scan's KV TTL.
- An open writes a `brief.opened` event, **once per day** — "opened on these
  days" is the signal, and a page refresh shouldn't be able to flood the log.
- Wrong, expired, revoked and never-existed all return one identical answer, so
  a stranger with a guessed id learns nothing.
- Kernel can open the page without a token while signed in to Access, which is
  what the page's own "preview" banner is for. A preview is not counted as the
  founder opening it.

Local note: with `HQ_ALLOW_UNGUARDED` set, a wrong token falls through to that
preview instead of a 404. In production, where Access is real, it is a 404.

Briefs expire from KV after 30 days; after that the lead stays but the brief is
gone, and the API says so plainly.

Nothing writes to a lead's email address on its own. HQ can now send, but only
through the outbox, and the outbox will not send a draft: a person reads the
words and approves them, and approving is what queues it. Claude reads and
phrases, the record decides, and a person approves, the same split as the
Double Cup intelligence layer.

## The hello@ mailbox

**What it changes:** `days_quiet` stops meaning "activity in HQ" and starts
meaning "a person was in touch". Mail on a lead's thread shows in the drawer
timeline, dated when it was sent. Mail that matches nobody waits in triage
instead of being guessed onto the wrong lead.

Two modules are copied from the Flight Deck build rather than written again —
`google-oauth.js` and `secrets.js`, both with a provenance header. Copied, not
imported, because `drafts/` is gitignored and never reaches the deploy; if you
fix one, fix both. `mail-guards.js` is a trimmed copy: Flight Deck uses
`isAutomated` to decide whether it may auto-reply, HQ uses it for a different
reason — an out-of-office is not somebody replying, and counting it as one
would make a dead lead look alive. HQ's transport is its own: Flight Deck pulls
`format=raw` and parses MIME because it also accepts mail from an Email Worker,
while HQ only ever reads Gmail and can take the cheap path (`history.list` plus
`format=full`, which leaves attachments behind as ids). A quiet ten minutes costs one request.

### Setting it up

1. **A Gmail label.** Create `Kernel/HQ` and a filter on `to:hello@…` that
   applies it. The sync is scoped to that label, so HQ never reads the rest of
   the mailbox — a smaller blast radius, and a much better answer when a client
   asks what your app can see. A label that doesn't exist is reported as an
   error rather than falling back to the whole inbox.
2. **`MAIL_SECRET_KEY`.** `openssl rand -base64 32`, then
   `npx wrangler pages secret put MAIL_SECRET_KEY`. With no key, connecting a
   mailbox is **refused** — a refresh token written in the clear would sit in
   the database, its backups and every export of them, and the moment to notice
   that is before the first one.
3. **An OAuth client** in Google Cloud (Web application), with the redirect URI
   `https://kernel-collective.com/api/hq/oauth` — exact to the character, or
   Google answers `redirect_uri_mismatch`. Scopes requested: `gmail.readonly`,
   `gmail.send`, `openid`, `email`. Send is sensitive rather than restricted,
   so it adds no review surface beyond what reading already costs. Still not
   `gmail.modify` or `mail.google.com`. kernel-collective.com is on Workspace,
   so this app can be marked **Internal**, which exempts it from
   restricted-scope verification, from the annual CASA assessment, from the
   100-test-user cap, and from the 7-day refresh token expiry an External app
   gets while it sits in Testing. A client on a personal Gmail has none of
   those exemptions, which is the case for an Email Worker transport.
4. **Connect it.** `POST /api/hq {action:"mail-connect", address, clientId,
   clientSecret}` returns an authorize URL; opening it and approving lands back
   on `/api/hq/oauth`, which stores the encrypted refresh token, resolves the
   label id and sets the cursor to the mailbox's current `historyId`. Nothing
   before that moment is imported — HQ starts from when it was connected.
   `{action:"mail-status"}` says where it stands and never returns the
   credential itself.

### How it stays current

Cloudflare Pages has **no scheduled handler**, so there is no cron in
`wrangler.toml` and the earlier plan to put one there was wrong. Two ways in,
neither required:

- **The board load.** `functions/api/hq.js` kicks a sync from `waitUntil` after
  the response when the last one is older than `HQ_SYNC_MINUTES` (10). It costs
  the board nothing and swallows its own errors — a mailbox that can't be
  reached must not take HQ down.
- **An outside push.** `POST /api/hq/sync` with
  `Authorization: Bearer $HQ_SYNC_TOKEN`, for a Worker on a cron or any pinger,
  if you want it current even when nobody opens the board.

Three failure modes are handled rather than discovered later: a refresh token
that's been revoked marks the mailbox `needs_auth` and says so; a cursor older
than Gmail's history window (roughly a week) is reset to now with the gap
reported, not papered over; and a paged history is followed to the end.

### Keeping the mailbox current

HQ syncs itself after a board load when the last sync is stale, which is
enough while someone is looking at it. Nobody is, most days, and Gmail keeps
only about a week of history: a fortnight without a board load and the cursor
expires, so the mail from that gap is never imported. The thread stays in
Gmail, but the lead's history in HQ has a hole in it and `awaiting_reply`
goes quietly wrong.

So there is a scheduled pinger, `.github/workflows/hq-sync.yml`, which POSTs
`/api/hq/sync` every two hours. Cloudflare Pages has no cron trigger of its
own, and Actions is free on a public repository. It needs `HQ_SYNC_TOKEN` as
both a repository secret and a Pages secret, the same value in each. The job
fails loudly when the mailbox needs re-authorising, which turns a silently
disconnected mailbox into an email from GitHub, and warns when a cursor reset
has cost you mail.

## Triage

The sync matches mail to a lead by address. What it cannot match goes to
triage, which has three answers, because "file it under a lead" is only one of
the things that is ever true of an unmatched thread:

* **File** it under a lead HQ already knows.
* **New lead** makes one out of the thread, prefilled from the mail, and
  carries the thread onto it in a single call so the two cannot come apart.
  Declining a real prospect happens here, at stage `nofit` — the lead exists,
  holds the thread, and stays out of what needs doing, so the same person
  writing again in March arrives with the history of having been told no.
* **Not a lead** is for mail that was never business: a vendor pitch, a
  newsletter, a wrong number. It sets `threads.dismissed_at`, which takes the
  thread out of triage and out of `v_attention`. Kept rather than deleted,
  with who and when, and reversible — the mail is still in Gmail either way.

**Reply** is available whichever of those is true, including none of them. The
draft hangs off the thread with no lead on it; the outbox falls back to the
address when there is no business name. It is still a draft, and a person
still approves it before anything is sent.

### How triage is sorted

The label decides which mail HQ can read. The scan (`hq/lib/mail-scan.js`)
sorts what got through, from the subject, headers and body text. It mirrors
Flight Deck's Incoming email, so it can be tried here before Dan's mailbox:

* **Looks like a request**: a part number with a quantity, condition or P/N
  label; words such as RFQ, quote, estimate or proposal; an attached list.
* **Needs a look**: replies, mail with none of those signs, and mail from a
  mailing system that still plainly asks for a quote.
* **Probably not**: bounces, out-of-offices and newsletters. Folded, not hidden.

A sender you have filed under a lead before moves up; one you have marked Not
a lead twice moves down. The body is read in memory and never stored: only the
verdict and a one-line reason are (`messages.scan_code`, `scan_reason`,
migration 0015, which has to be applied before the code that writes it).

Putting the label on a message by hand also brings it in on the next sync,
which is the way to rescue one the filter missed.

## The outbox

Replying to a lead from HQ, on their own thread. `gmail.send`, a composer that
carries In-Reply-To and References so the client sees one conversation, and
Flight Deck's outbox pattern: a message is written down before anything is
attempted, and the idempotency key is a UNIQUE constraint rather than a
decision made by the code doing the retrying.

One step differs from Flight Deck. There, an acknowledgement is queued the
moment the system decides to send it, because no person is involved. Here a
message is written as a **draft** and waits. Approving is what queues it, and
delivery only ever looks at `queued`. A draft can be edited, approved or
cancelled; a sent message is frozen by a trigger, because what a client
received cannot be edited afterwards to say something else.

Failure is boring on purpose. Gmail refusing the message counts an attempt and
leaves it queued until `MAX_ATTEMPTS`, then marks it failed with Google's own
reason on the row. A mailbox that is not connected is not the message's fault,
so it waits without burning an attempt and goes out when the mailbox is back.
A message that cannot even be built fails at once rather than three more times.

Actions: `{action:"outbox"}`, `{action:"draft", ...}`, `{action:"reply-draft",
thread_id, text}`, `{action:"approve-message", message_id}`,
`{action:"cancel-message", message_id}`, `{action:"send-outbox"}`. Approving
tries to deliver there and then; a board load delivers anything still waiting,
the same way it pulls the mailbox.

Triage now has a screen: unmatched threads are listed with who they are from,
and a lead picker files one. Setup has one too, so connecting the mailbox and
registering a demo app no longer mean posting JSON by hand.

Still to come: turning a message into line items. HQ stores metadata only, because Gmail holds
the client's mail and HQ holds the id. Flight Deck stores raw messages because
parsing requests out of them is the business. Porting that here would mean
keeping other people's email in a CRM that gets shown in demos, for no feature
anyone has asked for.

Local note: the OAuth round trip needs a public redirect, so connecting a
mailbox can't be done against `localhost`. Everything else about the sync is
covered by `hq/test/mail.mjs`, which runs the whole flow against a fake Google.

## Demo Watch

The demos sit behind Access, so the record of who opened what is already being
written by the thing standing in front of them. `pullAccessLogs` reads
`/accounts/{id}/access/logs/access_requests`, matches each row to a lead by
email (then by company domain), and puts it next to that lead: opens, days,
first and last, and **whether anyone has written to them since**. That last
column is the one that changes a Monday morning.

One limitation carried in the data rather than hidden: Access logs an
*authentication*, not a page view. A session that lasts all day is one row
however many times the page is opened. So `days` — the number of separate days
it was opened on — is the honest signal, and `opens` is reported beside it
rather than instead of it. Per-request audit logs exist if that ever isn't
enough, but they need configuring per application.

Three things it refuses to count, because each one would quietly inflate the
number: our own team opening our own demo (matched against `ACCESS_EMAILS`), an
app marked `internal` such as HQ itself, and a refused login. The rows are
kept and flagged rather than dropped, so the exclusion can be checked.

Needs `CF_ACCOUNT_ID` and a `CF_API_TOKEN` whose only permission is
Account · Access: Audit Logs · Read. Register an app's name once with
`{action:"register-app", appUid, name, buildSlug}` so the board shows "Roast
Desk" rather than a uuid; `{action:"demo-watch"}` reads it.

## The funnel

In D1, not Analytics Engine. At a studio site's volume one row per visit is
nothing, and keeping it in D1 means the funnel joins to leads, briefs and
Access opens in the same query language as everything else. Analytics Engine
is the move if per-visit rows ever stop being free. For plain pageview numbers
you don't need to own, Cloudflare Web Analytics is a dashboard toggle and costs
no code at all.

`/api/track` writes one thin row per visit: a first-party id, the path, the
referrer, the campaign tags, a country. No IP, no fingerprint, no third-party
script. The id lives in an **HttpOnly** cookie, which is the whole trick — the
scan posts from the same browser, so the cookie arrives with the submission and
`leads.visitor` is set server-side. No hidden form field, no id exposed to the
page, and nothing to add to the scan form.

To measure a page, add one line:

```html
<script src="/assets/track.js" defer></script>
```

`v_funnel` then reads end to end by where people came from: visitors → saw a
build page → became a lead → brief sent → opened a demo → signed. Every step
counts distinct people, so one enthusiastic refresher cannot move it. Crawlers
are flagged at ingest and excluded, and a refresh inside thirty minutes is the
same arrival rather than a second one.

## The pattern registry

Fourteen rules, each one already implemented in a named build — the revision
rule in Flight Deck, Roast Desk and HQ; release gating in Roast Desk; the
tokenised link and derived state here; two-states-one-drag in Farm of Dreams.
`pattern_uses` is a table rather than a text field on purpose: a pattern with
no implementations is a notion, and the tests enforce that every row has at
least one.

Content lives in `hq/seed/patterns.sql` and is edited there, because a registry
that can be edited casually stops being a record of what is proven.
`{action:"patterns"}` returns it; `{action:"patterns", about:"<the client's
problem in their words>"}` returns the ones that bear on it, so a scoping draft
can cite a real prior implementation instead of a promise. `publicOnly` gives
the client-facing subset.

## The scorecard

The proposal already specified the whole measurement regime — four targets,
each with a baseline, a target, a unit, a bonus and the *source* the number
comes from, three monthly readings, scored at month three. Nothing collected
it. This is where the readings live.

**They cannot live in the proposal.** Once issued, that body is the frozen
agreement; writing a measurement into it either breaks immutability or forks it
into a version the client never saw. Typing a month-1 number into the board's
proposal editor used to do exactly that: `saveProposal` found no open draft and
opened v2, and the distinction between what was agreed and what was measured
was gone. That is the failure the revision rule exists to prevent, reached
through the UI.

So: the agreement is frozen, its terms are copied into a scorecard at issue,
and readings are append-only events against that copy. A wrong number is
corrected by a later reading for the same period — latest wins, both kept.
`applyProposal` sorts out which is which: a save carrying only readings or a
hand-off date is routed to the scorecard, anything touching a term still opens
a revision. **The board's existing Save button is therefore already the reading
panel**, and no front-end change was needed.

Scoring is not reimplemented here. `levelAt` and `score` live in
`proposals.js`, which the board and the client-facing proposal page already
agree with; the tests assert the scorecard and `totals()` produce the same
earned figure. A third copy of that rule is how three implementations of one
rule start disagreeing.

Three things worth knowing about the behaviour:

- **Pace is not payment.** Months 1 and 2 show where a target is heading;
  month 3 is the one that settles it and pays. A target at its goal in month 1
  reads `pace: met`, `level: open`, `pay: 0`.
- **The real failure mode is nobody asking.** `reading_due` lands on the Today
  screen when a period is due — hand-off plus 30, 60, 90 — and something is
  missing, naming how many of how many are in. With no hand-off date nothing is
  due, because nothing can be scheduled from a date that doesn't exist.
- **A "done" target recorded as not done is settled**, not unmeasured. The
  proposal body can't tell those apart — `done` is just `false` until somebody
  says — but a reading can, which is the whole argument for keeping readings
  out of the document.

At the review, `{action:"score-review"}` drafts an invoice with a line per
target saying how it went, totalling what the rule pays, and closes the
scorecard. Drafted, not issued: a person still approves it, like every other
document here. It refuses while any target has no month-3 reading, and refuses
a second time.

Actions: `{action:"scorecard", id}`, `{action:"reading", id, target_id, period,
value|done}`, `{action:"handoff", id, date}`, `{action:"score-review", id}`,
`{action:"readings-due"}`. The drawer payload carries the scorecard too.

Not built yet: the client-side reading form. It's the brief-link pattern again
(hashed token, reissue revokes, expiry) plus a monthly email, and it needs a
clause in the proposal about who owes the number and by when — an unanswered
reading currently has no consequence.

## The page

`deploy/hq/index.html`, styled by `bench.css` (bump its `?v=` when it changes).
Gauges on the left stay in view while the page scrolls; at 820px and under they
become a strip across the top. The middle column is Needs you, then one panel
with a Projects tab and a Leads tab. The right column is the morning brief, new
leads per week, and "Also on the bench", where each line opens its panel in the
middle column (mail to sort, the outbox, stage flow and so on).

The gauges read the project list the tracker last pushed: open pitches (stage
`pipeline`), demos ready (heat 4 or 5 among those pitches), and hours this week
(activity since Monday, plus time kept in HQ that the tracker hasn't collected).
A push carries each project's 20 newest entries, so a project with 20 in one
week turns the hours reading into "at least". The lamp under them reads
`push.lastAlert` and each device's last success. It means an alert was sent,
not that the phone made a sound.

## Test leads

`hq/lib/test-leads.js` decides which leads are tests: a whole word "test" in the
name or business, or a `+test` email address. Test leads still alert and still
keep a badge wherever they show, but they fold away: one line at the end of
Needs you, a Test filter on the Leads tab, and any search. HQ's numbers leave
them out. The tick box in the lead's drawer
overrides the guess either way (stored as a `test` or `not-test` tag). The one
number that still includes them is Visitors to signed, which comes from the
`v_funnel` view.

## Push alerts

A new lead (a finished Lab scan, or a new lead from one of the site's forms)
sends a push alert to every device that turned alerts on: "New Lab scan",
then who and what they want room for. Tapping it opens HQ on that lead
(`/hq/?lead=…`). Once per lead, however often a scan step is retried: an
`alert.sent` event on the lead is the lock.

- **HQ is installable.** `manifest.webmanifest` names it Kernel HQ with the
  Lab mark (brass on green) as its icon, so the alert carries that name and
  icon. The manifest is fetched `use-credentials` because it sits behind
  Access with the rest of `/hq`.
- **iPhone needs the Home Screen.** iOS 16.4+ only allows web push from an
  app added to the Home Screen. The app keeps its own cookies, so it signs in
  to Access once on its own.
- **The service worker caches nothing.** It only shows alerts and handles the
  tap, so HQ still loads fresh, through Access, every time.
- **Setup** has an "Alerts on your phone" section: turn on, send a test, turn
  off, and the list of devices. A push service answering 404/410 deletes that
  device; other failures are counted and shown, never silently dropped.

Secrets (Pages, Production), then redeploy:

```
VAPID_PUBLIC_KEY    65-byte P-256 public key, base64url
VAPID_PRIVATE_KEY   its 32-byte private scalar, base64url
VAPID_SUBJECT       optional; default mailto:NOTIFY_EMAIL
```

With neither key set, nothing is sent and nothing fails. Setup's "Make a key
pair" generates both in the browser; `node -e "import('./hq/lib/webpush.js').then(m => m.generateVapidKeys()).then(console.log)"`
does the same from a terminal. Changing the keys invalidates every existing
subscription; each device just turns alerts on again.

**Pushover, alongside.** `hq/lib/pushover.js` sends the same new-lead alert
through the Pushover app, on the same once-per-lead claim. It needs no device
sign-up in HQ, and it does what browser push can't: a high-priority alert
always sounds and skips Pushover's quiet hours; at priority 2 it repeats every
minute (for up to 30 minutes) until acknowledged, and with Critical Alerts
allowed in the iPhone app it sounds through silent mode and Focus. Setup has a
"Pushover alerts" section with a test button.

```
PUSHOVER_TOKEN      the application's API token (pushover.net, Create an Application)
PUSHOVER_USER       user key, group key, or several user keys comma-separated
PUSHOVER_PRIORITY   optional; -1, 0, 1 or 2 (default 1, high)
PUSHOVER_SOUND      optional; a Pushover sound name
```

With no token or user it's a quiet no-op. Like `webpush.js` it knows nothing
about HQ and can be copied as-is.

**More than new leads.** `hq/lib/reminders.js` adds two alerts on the same
devices, with no migration (both are rows in the events log):

- *Morning brief.* The tracker's morning run POSTs `/api/hq/sync` with
  `{ brief: { day, text, headline? } }`. HQ keeps the text and alerts once per
  day; tapping opens it in HQ (`/hq/?brief=<day>`).
- *Follow-ups due.* Each scheduled `/api/hq/sync` ping checks for leads whose
  next step is due today or earlier (not paused, not a fit, not alumni) and
  tracker projects whose next touch is due. The first ping at or after
  `HQ_ALERT_HOUR` (default 7) in `HQ_TZ` (default America/Chicago) sends one
  digest; nothing due sends nothing.

Setup also shows how the last lead alert went (reached N devices, failed and
why, or no devices subscribed), so a missed alert can be explained.

**Reusing it.** `hq/lib/webpush.js`, `deploy/hq/sw.js` and
`deploy/hq/alerts.js` know nothing about HQ: copy them into Studio Desk or a
client build, give it its own keys, icon and a subscriptions table like
`0012_push.sql`, and call `sendPush(subscription, { title, body, url, tag }, keys)`.

## A note on what this holds

HQ is a system of record about other people — their words from the scan, their
money, their contact details. Two habits worth keeping: what goes in the notes
stays factual, because this screen gets shown in demos, and mail bodies are
never copied in once the sync lands. Gmail keeps the mail; HQ keeps the id.

## Time from mail and meetings

`hq/lib/time.js`, migration 0014. HQ suggests time entries from mail sent to,
and meetings held with, the people on a project (Projects, "Time", "Client
contacts by project"). Gmail is only asked for sent mail to those addresses and
domains; a meeting with nobody from a project is dropped in memory. Mail
estimates 10 minutes for the first message on a thread that day and 5 for
each one after (max 45); a meeting counts its real length once it's over.

The contact list fills itself in (`fillContacts`, `added_by = 'auto'`): each
project's client site among its links becomes `@domain`, an email in its
contact line is added, and a lead whose website or business matches the
project adds its address (and its domain unless it's free mail). A domain two
projects would share is left for a person. Removing a contact mutes it, so
HQ never adds it back; adding it by hand unmutes it.

A suggestion filed under a project counts on its own after a day
(`KEEP_AFTER_HOURS`, marked `reviewed_by = 'auto'`) unless someone changes or
dismisses it; one no contact rule could file waits for a person. "Add time" in
the same drawer records time HQ can't see (source `manual`), counted at once
as real time. The tracker's scheduled run collects
kept entries with `POST /api/hq/sync {time:'collect'}` and confirms with
`{time:'collected', ids}`, so each entry reaches the tracker once.

Capture runs after a board load (at most hourly, `HQ_TIME_MINUTES`), on the
two-hourly mailbox ping, and from "Check now". Meetings need the
`calendar.events.readonly` scope: reconnect Google in HQ setup once. Set
`HQ_CALENDARS` (comma-separated calendar ids, default `primary`) to read a
calendar shared with the connected account, and `HQ_TZ` for the day boundary
(default America/Chicago).
