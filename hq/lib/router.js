// One entry point for /api/hq, shared by the Pages Function and server.mjs,
// so what the tests exercise is what production runs.

import { identify } from './access.js';
import { board, stages, detail, create, update } from './leads.js';
import { readBrief, sendBrief, verifyLink, recordOpen } from './brief.js';
import { assist } from './ai.js';
import { checkClaude } from '../../scan/lib/claude.js';
import { checkTurnstile } from '../../scan/lib/guard.js';
import { models as scanModels } from '../../scan/lib/pipeline.js';
import { addNote } from './events.js';
import { mailStatus, startConnect, syncMailbox, unassignedThreads, assignThread,
         dismissThread, restoreThread, dismissedThreads } from './mail-sync.js';
import { outbox, draft, replyDraft, approve, cancel, deliverOutbox } from './mail-outbox.js';
import { patterns, patternsFor } from './patterns.js';
import { scorecardFor, recordReading, setHandoff, invoiceReview, readingsDue } from './scorecard.js';
import { demoWatch, pullAccessLogs, registerApp } from './demo-watch.js';
import { funnel, recordVisit, visitorFromCookie, newVisitor, COOKIE } from './track.js';
import { trackerProjects } from './projects.js';
import { pushStatus, subscribe, unsubscribe, notifyAll, pushoverTest } from './push.js';
import { morningBrief, followUpsDue } from './reminders.js';
import { localDay } from './time.js';
import { timeBoard, reviewEntry, addEntry, addContact, removeContact, captureTime } from './time.js';

// GET /api/brief?id=…&t=…  — public, with the token as the only key. Kernel
// can also open it signed in to Access, which is the page's preview banner.
// One answer for wrong, expired, revoked and never-existed: a stranger with a
// guessed id learns nothing from it.
// POST /api/track — public, same-origin, unauthenticated by design. Returns
// the visitor id so the caller can set the cookie; the page never sees it.
const MAX_BEACON = 2048;

const outboxRow = (db, id) => db.get('SELECT * FROM outbox WHERE id = ?', [id]);

export async function trackBeacon({ db, env = {}, request, text = '', cookie = '', origin = null, country = null, userAgent = '' }) {
  const allowed = String(env.ALLOWED_ORIGIN ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  if (origin && allowed.length && !allowed.includes(origin)) return { status: 403, visitor: null };

  const visitor = visitorFromCookie(cookie) || newVisitor();
  if (!db) return { status: 204, visitor };
  try {
    const body = JSON.parse(String(text).slice(0, MAX_BEACON) || '{}');
    const path = String(body.path ?? '/');
    if (!path.startsWith('/')) return { status: 400, visitor };
    await recordVisit(db, { visitor, path, referrer: body.ref, utm: body.utm ?? {}, country, userAgent });
  } catch (e) {
    // A beacon is never worth an error in the page.
    console.error('track:', e.message);
  }
  return { status: 204, visitor };
}

export { COOKIE };

const NOT_FOUND = {
  status: 404,
  body: { status: 'error', message: "We couldn't find that brief. The link may have expired." },
};

export async function briefPage({ search = '', db, env = {}, request }) {
  const q = new URLSearchParams(search);
  const id = q.get('id') || '';
  const token = q.get('t') || '';
  if (!id) return NOT_FOUND;

  const lead = db && token ? await verifyLink(db, id, token) : null;
  let preview = false;
  if (!lead) {
    const who = await identify(request || new Request('https://hq.local'), env);
    if (!who.ok) return NOT_FOUND;
    preview = true;
  }

  const record = await readBrief(env, id);
  if (!record || !record.brief) return NOT_FOUND;

  if (lead && db) {
    // Logging an open must never stop someone reading their own brief.
    try { await recordOpen(db, lead); } catch (e) { console.error('brief open:', e.message); }
  }
  return {
    status: 200,
    body: {
      status: 'ok', brief: record.brief, input: record.input, createdAt: record.createdAt,
      ...(preview ? { preview: true } : {}),
    },
  };
}

const LEAKS = /SQLITE|D1_|UNIQUE constraint|FOREIGN KEY|no such|immutable|append-only|syntax error/i;

export async function respond({ method, search = '', body = {}, db, env = {}, request, fetchImpl = fetch }) {
  const who = await identify(request || new Request('https://hq.local'), env);
  if (!who.ok) {
    return { status: 401, body: { status: 'error', reason: who.reason, seen: who.seen } };
  }
  if (!db) {
    return { status: 503, body: { status: 'error', message: "HQ isn't connected to its database yet." } };
  }

  try {
    if (method === 'GET') {
      // /api/hq?check=claude — one tiny call per model the scan uses, to tell
      // an expired key from an empty balance or a retired model id.
      if (new URLSearchParams(search).get('check') === 'claude') {
        const m = scanModels(env);
        const keySet = !!env.ANTHROPIC_API_KEY;
        const results = keySet ? await Promise.all([...new Set([m.research, m.writer])].map((model) => checkClaude(env, model, fetchImpl))) : [];
        const turnstile = await checkTurnstile(env, fetchImpl);
        return { status: 200, body: { status: 'ok', keySet, scanEnabled: env.SCAN_ENABLED === 'true', results, turnstile } };
      }
      const id = new URLSearchParams(search).get('id');
      if (id) {
        const lead = await detail(db, id);
        if (!lead) return { status: 404, body: { status: 'error', message: "That lead isn't here." } };
        return { status: 200, body: { status: 'ok', user: who.email, lead, brief: await readBrief(env, lead.briefId) } };
      }
      const [leads, stageList] = await Promise.all([board(db), stages(db)]);
      return { status: 200, body: { status: 'ok', user: who.email, leads, stages: stageList } };
    }

    if (method === 'POST') {
      const action = body?.action;
      if (action === 'create') {
        return { status: 200, body: { status: 'ok', lead: await create(db, body.lead || {}, who.email) } };
      }
      if (action === 'update') {
        if (!body.id) throw new Error('Which lead?');
        return { status: 200, body: { status: 'ok', lead: await update(db, body.id, body.fields || {}, who.email) } };
      }
      if (action === 'note') {
        if (!body.id || !String(body.text || '').trim()) throw new Error('A note needs some words.');
        const kind = ['note', 'call'].includes(body.kind) ? body.kind : 'note';
        await addNote(db, { lead_id: body.id, kind, text: String(body.text).trim(), by: who.email });
        return { status: 200, body: { status: 'ok' } };
      }
      if (action === 'send-brief') {
        await sendBrief(env, db, body.id, who.email, fetchImpl);
        return { status: 200, body: { status: 'ok' } };
      }
      if (action === 'scorecard') {
        if (!body.id) throw new Error('Which lead?');
        return { status: 200, body: { status: 'ok', scorecard: await scorecardFor(db, body.id) } };
      }
      if (action === 'reading') {
        const out = await recordReading(db, {
          targetId: body.target_id, period: body.period, value: body.value,
          done: body.done, note: body.note, user: who.email });
        return { status: 200, body: { status: 'ok', ...out,
          scorecard: body.id ? await scorecardFor(db, body.id) : null } };
      }
      if (action === 'handoff') {
        if (!body.id) throw new Error('Which lead?');
        return { status: 200, body: { status: 'ok',
          scorecard: await setHandoff(db, { leadId: body.id, date: body.date, user: who.email }) } };
      }
      if (action === 'score-review') {
        if (!body.id) throw new Error('Which lead?');
        return { status: 200, body: { status: 'ok', ...(await invoiceReview(db, { leadId: body.id, user: who.email })) } };
      }
      if (action === 'readings-due') {
        return { status: 200, body: { status: 'ok', due: await readingsDue(db) } };
      }
      if (action === 'patterns') {
        return { status: 200, body: { status: 'ok',
          patterns: body.about ? await patternsFor(db, body.about) : await patterns(db, { publicOnly: !!body.publicOnly }) } };
      }
      if (action === 'demo-watch') {
        return { status: 200, body: { status: 'ok', demos: await demoWatch(db, { days: body.days ?? 90 }) } };
      }
      if (action === 'demo-pull') {
        return { status: 200, body: { status: 'ok', pull: await pullAccessLogs(db, env, { fetcher: fetchImpl }) } };
      }
      if (action === 'register-app') {
        return { status: 200, body: { status: 'ok', app: await registerApp(db, {
          appUid: body.appUid, name: body.name, appDomain: body.appDomain,
          buildSlug: body.buildSlug, internal: body.internal }) } };
      }
      // Push alerts. Status is everything the setup panel shows; a test goes
      // to the one device that asked, so testing a phone doesn't buzz a laptop.
      if (action === 'push-status') {
        return { status: 200, body: { status: 'ok', push: await pushStatus(db, env) } };
      }
      if (action === 'push-subscribe') {
        const device = await subscribe(db, { subscription: body.subscription, label: body.label, user: who.email });
        return { status: 200, body: { status: 'ok', device, push: await pushStatus(db, env) } };
      }
      if (action === 'push-unsubscribe') {
        await unsubscribe(db, body.endpoint);
        return { status: 200, body: { status: 'ok', push: await pushStatus(db, env) } };
      }
      if (action === 'push-test') {
        if (!body.endpoint) throw new Error('Which device?');
        const sent = await notifyAll(db, env, {
          title: 'Kernel HQ', body: 'Alerts are on. New leads will show up here.', url: '/hq/', tag: 'hq-test',
        }, { only: body.endpoint, fetcher: fetchImpl });
        return { status: 200, body: { status: 'ok', sent, push: await pushStatus(db, env) } };
      }
      if (action === 'pushover-test') {
        const sent = await pushoverTest(env, { fetcher: fetchImpl });
        return { status: 200, body: { status: 'ok', sent, push: await pushStatus(db, env) } };
      }
      if (action === 'morning-brief') {
        return { status: 200, body: { status: 'ok', brief: await morningBrief(db, body.day) } };
      }
      if (action === 'follow-ups') {
        const today = localDay(new Date().toISOString(), env.HQ_TZ || 'America/Chicago');
        return { status: 200, body: { status: 'ok', today, ...(await followUpsDue(db, today)) } };
      }
      if (action === 'projects') {
        return { status: 200, body: { status: 'ok', ...(await trackerProjects(db)) } };
      }
      if (action === 'time') {
        return { status: 200, body: { status: 'ok', ...(await timeBoard(db)) } };
      }
      if (action === 'time-review') {
        if (!body.id) throw new Error('Which entry?');
        const entry = await reviewEntry(db, { id: body.id, status: body.status, projectId: body.projectId,
          minutes: body.minutes, title: body.title, remember: !!body.remember, by: who.email });
        return { status: 200, body: { status: 'ok', entry, ...(await timeBoard(db)) } };
      }
      if (action === 'time-add') {
        const entry = await addEntry(db, { projectId: body.projectId, minutes: body.minutes, title: body.title,
          day: body.day, by: who.email, tz: env.HQ_TZ || 'America/Chicago' });
        return { status: 200, body: { status: 'ok', entry, ...(await timeBoard(db)) } };
      }
      if (action === 'time-contact-add') {
        await addContact(db, { pattern: body.pattern, projectId: body.projectId, by: who.email });
        return { status: 200, body: { status: 'ok', ...(await timeBoard(db)) } };
      }
      if (action === 'time-contact-remove') {
        await removeContact(db, body.pattern);
        return { status: 200, body: { status: 'ok', ...(await timeBoard(db)) } };
      }
      if (action === 'time-scan') {
        const capture = await captureTime(db, env, { fetcher: fetchImpl });
        return { status: 200, body: { status: 'ok', result: capture, ...(await timeBoard(db)) } };
      }
      if (action === 'funnel') {
        return { status: 200, body: { status: 'ok', funnel: await funnel(db, { days: body.days ?? 90 }) } };
      }
      if (action === 'mail-status') {
        return { status: 200, body: { status: 'ok', mail: await mailStatus(db, env) } };
      }
      if (action === 'mail-connect') {
        // The redirect has to match what is registered with Google to the
        // character, so it is built from the origin that is serving HQ rather
        // than from a setting that can drift out of step.
        const origin = new URL(request?.url || 'https://kernel-collective.com').origin;
        const { url } = await startConnect(db, env, {
          address: body.address, clientId: body.clientId, clientSecret: body.clientSecret,
          label: body.label, redirectUri: `${origin}/api/hq/oauth`,
        });
        return { status: 200, body: { status: 'ok', authorizeUrl: url } };
      }
      if (action === 'mail-sync') {
        return { status: 200, body: { status: 'ok', sync: await syncMailbox(db, env, { fetcher: fetchImpl }) } };
      }
      if (action === 'threads') {
        return { status: 200, body: { status: 'ok', threads: await unassignedThreads(db) } };
      }
      if (action === 'assign-thread') {
        if (!body.thread_id || !body.id) throw new Error('Which thread, and which lead?');
        return { status: 200, body: { status: 'ok', thread: await assignThread(db, body.thread_id, body.id) } };
      }
      // Triage's other two answers. A thread can become a lead it has no
      // match for yet, or be judged not business at all.
      if (action === 'lead-from-thread') {
        if (!body.thread_id) throw new Error('Which thread?');
        const thread = await db.get('SELECT * FROM threads WHERE id = ?', [body.thread_id]);
        if (!thread) throw new Error('That thread is no longer here.');
        const lead = await create(db, { ...(body.lead || {}), source: body.lead?.source || 'contact' },
          who.email);
        // 'nofit' is how a real prospect is declined: the lead exists, carries
        // the thread, and stays out of what needs doing. Dismissal is for mail
        // that was never a lead, which is a different action.
        if (body.stage) await update(db, lead.id, { stage: body.stage }, who.email);
        await assignThread(db, body.thread_id, lead.id);
        return { status: 200, body: { status: 'ok', lead: await detail(db, lead.id) } };
      }
      if (action === 'dismiss-thread') {
        if (!body.thread_id) throw new Error('Which thread?');
        return { status: 200,
                 body: { status: 'ok', thread: await dismissThread(db, body.thread_id, who.email) } };
      }
      if (action === 'restore-thread') {
        if (!body.thread_id) throw new Error('Which thread?');
        return { status: 200,
                 body: { status: 'ok', thread: await restoreThread(db, body.thread_id) } };
      }
      if (action === 'dismissed-threads') {
        return { status: 200, body: { status: 'ok', threads: await dismissedThreads(db) } };
      }
      // The outbox. Writing a draft and sending it are deliberately two
      // calls: nothing leaves HQ without a person reading the words first.
      if (action === 'outbox') {
        return { status: 200, body: { status: 'ok', outbox: await outbox(db, { limit: body.limit }) } };
      }
      if (action === 'draft') {
        const row = await draft(db, { ...body, by: who.email });
        return { status: 200, body: { status: 'ok', message: row } };
      }
      if (action === 'reply-draft') {
        if (!body.thread_id) throw new Error('Which thread?');
        const row = await replyDraft(db, { thread_id: body.thread_id, text: body.text, by: who.email });
        return { status: 200, body: { status: 'ok', message: row } };
      }
      if (action === 'approve-message') {
        if (!body.message_id) throw new Error('Which message?');
        const row = await approve(db, body.message_id, who.email);
        // Approving is the moment a person said yes, so try it at once
        // rather than leaving it for the next board load.
        const sent = await deliverOutbox(db, env, { fetcher: fetchImpl, limit: 1 });
        return { status: 200, body: { status: 'ok', message: await outboxRow(db, row.id), sent } };
      }
      if (action === 'cancel-message') {
        if (!body.message_id) throw new Error('Which message?');
        return { status: 200, body: { status: 'ok', message: await cancel(db, body.message_id) } };
      }
      if (action === 'send-outbox') {
        return { status: 200, body: { status: 'ok', sent: await deliverOutbox(db, env, { fetcher: fetchImpl }) } };
      }
      if (action === 'ai') {
        const lead = await detail(db, body.id);
        if (!lead) throw new Error("That lead isn't here.");
        const brief = await readBrief(env, lead.briefId);
        const note = await assist(env, db, {
          lead, brief, task: body.task, prompt: body.prompt, user: who.email,
        }, fetchImpl);
        return { status: 200, body: { status: 'ok', note: { at: note.at, kind: note.kind, text: note.text } } };
      }
      throw new Error('Unknown action.');
    }

    return { status: 405, body: { status: 'error', message: 'Method not allowed.' } };
  } catch (e) {
    const message = LEAKS.test(e.message || '') ? 'Something went wrong saving that.' : (e.message || 'Something went wrong.');
    if (LEAKS.test(e.message || '')) console.error('hq:', e.message);
    return { status: 400, body: { status: 'error', message } };
  }
}
