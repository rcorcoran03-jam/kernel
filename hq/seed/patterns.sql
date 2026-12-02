-- The registry as it actually stands, from builds that exist. Everything here
-- is a rule that has already been applied somewhere, not an intention.

INSERT INTO patterns (id, slug, name, problem, rule, reach_for, status, public) VALUES
 ('pat_revision','revision-rule','The revision rule',
  'A quote, proposal or spec gets edited after it was agreed, and nobody can say what the client actually accepted.',
  'One editable draft per document. Approving it freezes it. A change is a new draft copied forward from the approved version, which is superseded rather than edited. The database enforces both: a partial unique index allows one draft, a trigger refuses an update to an approved row.',
  'Anything a client agrees to and then wants changed: quotes, proposals, statements of work, prices.','proven',1),

 ('pat_derived','derived-state','Derived state, not stored status',
  'Status columns rot. A pipeline stage someone has to remember to update is lying within a month, and a lying dashboard is worse than none.',
  'No field a human has to remember to update. Every status is computed from facts that arrive on their own — events, documents, messages. Where a field must be stored, the act of the work writes it: dragging a card is the move itself.',
  'Any internal tool with a stage, a status, a last-contact date or a health indicator.','proven',1),

 ('pat_events','append-only-events','Append-only event log',
  'State that is overwritten cannot be explained afterwards: you can see what a record says, never how it got there.',
  'One append-only table. Update and delete are refused by trigger. Every derived number is a query over it, and re-homing a record means moving what hangs off the log rather than rewriting it.',
  'Anything where "how did this get here" will be asked: money, pipelines, inventory, access.','proven',1),

 ('pat_idempotency','idempotency-key','Client-supplied idempotency key',
  'A tablet syncs twice because the first response was lost, a Save button is double-clicked, a webhook is replayed — and the record is silently duplicated.',
  'Every write that could arrive twice carries a key chosen by the caller, unique in the database. The second arrival is a no-op that returns the first result. Never key on a timestamp: a key that never collides protects nothing.',
  'Offline-capable capture, webhooks, scheduled syncs, anything with a Send or Save button.','proven',1),

 ('pat_approval','release-gating','Release gating',
  'Work leaves the building without anyone named having approved it, and the audit question has no answer.',
  'Nothing is released, sent or published without a recorded approver and a timestamp on the row that was approved. The gate is in the data, not in the interface.',
  'Batch release, publishing, sending priced documents, anything a regulator or a client might ask about.','proven',1),

 ('pat_token_link','tokenised-link','Tokenised read link',
  'Work has to be read by someone outside the organisation who should not need an account, and emailing the content loses every signal about whether it was read.',
  'A long random token in the link; only its hash is stored. Issuing a new link revokes the previous one, links expire, and an open is logged once per day. Wrong, expired, revoked and never-existed all return one identical answer.',
  'Client deliverables, briefs, proposals, previews — anything read once by one person.','proven',1),

 ('pat_narrow_scope','narrowest-credential','The narrowest credential that does the job',
  'An integration asks for everything it might one day need, so a bug or a leak reaches the whole account, and the client has no good answer to "what can it see?".',
  'Request the smallest scope, then narrow again inside it: read-only rather than modify, one label rather than the mailbox, one folder rather than the drive. Adding scope later costs a second consent, which is the right price.',
  'Any integration with a mailbox, drive, calendar or payment account.','proven',1),

 ('pat_secrets','no-plaintext-credentials','Refuse to store in the clear',
  'A credential written as plaintext sits in the database, in its backups and in every export of them. The moment to notice is before the first one, not after the tenth.',
  'Credentials are encrypted at rest with a key held outside the database. With no key configured the write fails and says why — never "stored for now".',
  'OAuth refresh tokens, client secrets, API keys belonging to someone else.','proven',1),

 ('pat_one_origin','one-origin-one-release','Private desk, public page, one release',
  'The private tool and the public site drift into two deployments, two auth stories and two places to forget.',
  'Both served from one origin and one release. The private half sits behind an identity gate that covers the production hostname and every preview URL, because a preview deployment is otherwise an open door.',
  'Any client-facing build with an operator side.','proven',1),

 ('pat_leave_behind','single-file-leave-behind','Single-file leave-behind',
  'A demo that needs an account, a server or a call to see is a demo nobody tries on a Saturday.',
  'One HTML file with its data inside it. It opens from a download, works with no network, and is the thing you hand over at the end of a meeting.',
  'Pitches, prototypes, anything shown to someone who has not bought yet.','proven',1),

 ('pat_machine_human','machine-not-person','A machine is not a person',
  'Automated traffic counts as human activity: an out-of-office reads as a reply, a bot read as a visit, and every "last contact" number quietly becomes wrong.',
  'Detect machine-generated activity at the point of ingest, store it with the reason, and exclude it from anything that means "a person did this" — while keeping it visible as something that happened.',
  'Inbound mail, form submissions, open and click tracking, visit counting.','proven',1),

 ('pat_safe_seed','safe-seed-data','Seed data safe to show',
  'Demo data made from real clients cannot be shown to anyone, so the demo is either empty or a liability.',
  'Invented organisations, synthetic figures, real structure. Marked as such in the file. Plausible enough to read as true, fictional enough to put on a screen in front of strangers.',
  'Every demo, every test fixture, every screenshot.','proven',1),

 ('pat_before_after','two-states-one-drag','Two states, one drag',
  'A proposal to change a place is argued in prose, and the reader never sees the change.',
  'The same frame, two states, one slider. The whole composition moves together — not just the subject but the signage, the labels and the light — so the comparison is honest rather than flattering.',
  'Site plans, redesigns, before-and-after of anything physical.','proven',1),

 ('pat_summary_first','summary-first','Summary first, appendix behind it',
  'A long document buries its argument in the middle, and a partner who reads the first screen leaves with nothing.',
  'The whole case on the first screen: the idea, one image, the sequence. Everything else in collapsible sections below, labelled as optional. Depth available, never compulsory.',
  'Partner briefs, proposals, anything long enough that nobody will read all of it.','proven',1);

INSERT INTO pattern_uses (id, pattern_id, build, detail, reference) VALUES
 ('use_1','pat_revision','flight-deck','Quote revisions: one draft, issue freezes it','lib/quotes.js'),
 ('use_2','pat_revision','kernel-hq','Proposals: saving writes the draft, issuing approves it','hq/lib/proposals.js'),
 ('use_3','pat_revision','roast-desk','Roast profile versions: an approved profile is superseded, never edited',NULL),
 ('use_4','pat_derived','kernel-hq','No stage or last-contact column; v_lead_state computes both','hq/migrations/0002_hq_derived.sql'),
 ('use_5','pat_events','kernel-hq','events table, update and delete refused by trigger','hq/migrations/0001_hq.sql'),
 ('use_6','pat_idempotency','roast-desk','batches.client_key, generated on the Pad before the record reaches the network',NULL),
 ('use_7','pat_idempotency','kernel-hq','events(source, source_key); the Gmail message id is the key','hq/lib/events.js'),
 ('use_8','pat_approval','roast-desk','Batch release needs a named approver before a lot ships',NULL),
 ('use_9','pat_approval','kernel-hq','A proposal version carries approved_at and approved_by','hq/lib/proposals.js'),
 ('use_10','pat_token_link','kernel-hq','Brief links: hash stored, reissue revokes, open logged once a day','hq/lib/brief.js'),
 ('use_11','pat_narrow_scope','kernel-hq','hello@ sync: gmail.readonly, scoped to one label','hq/lib/mail-sync.js'),
 ('use_12','pat_secrets','flight-deck','Mailbox client secret and refresh token encrypted at rest','lib/secrets.js'),
 ('use_13','pat_secrets','kernel-hq','No MAIL_SECRET_KEY, no mailbox connection','hq/lib/secrets.js'),
 ('use_14','pat_one_origin','flight-deck','Public preview and the desk on one Pages project',NULL),
 ('use_15','pat_one_origin','kernel-hq','/hq behind Access on the Kernel site, same release','wrangler.toml'),
 ('use_16','pat_leave_behind','roast-desk','The Roast Pad: one file, demo data inside, opens from a download',NULL),
 ('use_17','pat_leave_behind','jobquest','Single-file job search app',NULL),
 ('use_18','pat_machine_human','kernel-hq','Auto-replies stored with a reason, excluded from contact','hq/lib/mail-guards.js'),
 ('use_19','pat_safe_seed','kernel-hq','Invented orgs and synthetic figures in every seed file','hq/seed/demo.sql'),
 ('use_20','pat_before_after','farm-of-dreams','Golf course to farm: land, signage and logo sweep together',NULL),
 ('use_21','pat_summary_first','farm-of-dreams','Executive summary, then an appendix of collapsible plates',NULL);
