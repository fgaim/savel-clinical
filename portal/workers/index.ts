/**
 * erena worker: owns all long-running work (collection, triage, briefs, drafts).
 * Recurring work is BullMQ repeatables, not host cron (savel-core convention).
 */
import { writeFileSync } from 'node:fs';
import { Worker } from 'bullmq';
import { QUEUES, queue, redis, enqueueCollect, enqueueCommunity, enqueueTriage, type CollectJob, type TriageJob, type BriefJob, type DraftJob, type DraftVerifyJob, type KbJob, type SnapshotJob, type EvalJob, type FactCheckJob, type FullTextJob, type BootstrapJob, type CommunityJob, type ScanJob, type StanceJob, type SpeechJob, enqueueKb, enqueueSnapshot } from '@/lib/queue';
import { runSource, dueSources } from '@/lib/pipeline/collect';
import { triagePending } from '@/lib/pipeline/triage';
import { buildBrief } from '@/lib/pipeline/brief';
import { collectRun, checkRun } from '@/lib/pipeline/bootstrap';
import { createDraft, reverifyDraft } from '@/lib/pipeline/draft';
import { proposeDraft } from '@/lib/pipeline/auto-draft';
import { proposeFactCheck, runFactCheck, sweepFactChecks } from '@/lib/pipeline/fact-check';
import { fetchFullText, sweepFullText } from '@/lib/pipeline/fulltext';
import { sweepSynopses } from '@/lib/pipeline/synopsis';
import { notify, itemFollowers } from '@/lib/notify';
import { syncSources } from '@/lib/sources';
import { syncKnowledge } from '@/lib/knowledge';
import { ingestDocument } from '@/lib/pipeline/kb';
import { backfillClaims } from '@/lib/pipeline/claims';
import { snapshotItem } from '@/lib/pipeline/snapshot';
import { runEval } from '@/lib/eval';
import { sendEmail } from '@/lib/email';
import { memberBriefEmail, sendBriefToSubscribers, sendInvitation } from '@/lib/subscribers';
import { runAiScan } from '@/lib/scan';
import { runNetwork } from '@/lib/pipeline/network';
import { backfillStance } from '@/lib/pipeline/stance';
import { refreshAllActorStances } from '@/lib/actor-stance';
import { config } from '@/lib/config';
import { getSetting, settingNumber } from '@/lib/settings';
import { applyBriefSchedules, scheduledFor, SCHEDULES } from '@/lib/schedules';
import { prisma } from '@/lib/prisma';
import { pruneBriefAudio, pruneDocAudio, recordBrief, recordDoc, recordPublished, recordTransient, sweepAudio, sweepTransientAudio } from '@/lib/speech-record';
import { clearPromptCache } from '@/lib/prompts';
import { createLogger } from '@/lib/logger';

const log = createLogger('worker');
const connection = redis();

const workers = [
  new Worker<CollectJob>(QUEUES.collect, async (job) => {
    const r = await runSource(job.data.sourceId);
    if (r.created.length) await enqueueTriage({});
    return { fetched: r.fetched, created: r.created.length, error: r.error };
  }, { connection, concurrency: 3 }),

  new Worker<TriageJob>(QUEUES.triage, async (job) => {
    if (!(await getSetting<boolean>('llm.enabled'))) return { skipped: 'llm disabled' };
    return { triaged: await triagePending(job.data.itemIds) };
  }, { connection, concurrency: 1 }),

  new Worker<BriefJob>(QUEUES.brief, async (job) => {
    // Retries rebuild the same period: it ends when the job was created, not when it retried.
    const id = await buildBrief(job.data.kind, new Date(job.data.date ?? job.timestamp), { final: isLastAttempt(job), archive: job.data.archive });
    await noteIfWithoutSummary(id);
    await pruneBriefAudio(id).catch((e) => log.warn({ briefId: id, err: (e as Error).message }, 'audio prune failed')); // a rebuild's text is new
    return { briefId: id };
  }, { connection, concurrency: 1 }),

  // Phonon takes a few CPUs while it speaks: one recording at a time.
  new Worker<SpeechJob>(QUEUES.speech, async (job) => {
    const d = job.data;
    if (d.kind === 'brief') return recordBrief(d.briefId);
    if (d.kind === 'transient') return recordTransient(d.of, d.id);
    if (d.kind === 'draft') return recordTransient('drafts', d.draftId);
    if (d.kind === 'article') return recordDoc('articles', d.articleId);
    if (d.kind === 'article-prune') return { removed: await pruneDocAudio('articles', d.articleId) };
    if (d.kind === 'article-published') return recordPublished(d.articleId);
    return { removed: await pruneBriefAudio(d.briefId) };
  }, { connection, concurrency: 1 }),

  new Worker<DraftJob>(QUEUES.draft, async (job) => {
    const { itemId, kind, ...opts } = job.data;
    const id = await createDraft(itemId, kind, opts);
    // Whoever asked, and everyone following the item, hears that it is ready to check.
    const [followers, it] = await Promise.all([
      itemFollowers(job.data.itemId),
      prisma.item.findUnique({ where: { id: job.data.itemId }, select: { oneLiner: true, title: true } }),
    ]);
    await notify([job.data.userId, ...followers], {
      type: 'DRAFT_READY',
      title: job.data.auto ? 'The agent drafted a response for you to check' : 'Your draft is ready to check',
      body: (it?.oneLiner || it?.title || '').slice(0, 200) || undefined,
      href: `/items/${job.data.itemId}`,
    });
    return { draftId: id };
  }, { connection, concurrency: 2 }),

  new Worker<DraftVerifyJob>(QUEUES.draftVerify, async (job) => reverifyDraft(job.data.draftId), { connection, concurrency: 2 }),

  new Worker<KbJob>(QUEUES.kb, async (job) => {
    const r = await ingestDocument(job.data.documentId);
    // Transient network failures (e.g. the collector restarting) are retried by BullMQ.
    if (r.error && /socket|ECONNREFUSED|ECONNRESET|fetch failed|timed? ?out|aborted/i.test(r.error)) throw new Error(r.error);
    return r;
  }, { connection, concurrency: 2 }),

  // Wayback rate-limits anonymous saves, so snapshots run one at a time.
  new Worker<SnapshotJob>(QUEUES.snapshot, async (job) => snapshotItem(job.data.itemId), { connection, concurrency: 1 }),

  // Read prompts fresh: a run right after a prompt change must measure the new prompt.
  new Worker<EvalJob>(QUEUES.eval, async (job) => {
    clearPromptCache();
    return { runId: await runEval({ triggeredById: job.data.triggeredById }) };
  }, { connection, concurrency: 1 }),

  // One at a time: each check runs a web search through the shared SearXNG instance.
  new Worker<FullTextJob>(QUEUES.fullText, async (job) => fetchFullText(job.data.itemId), { connection, concurrency: 2 }),

  new Worker<FactCheckJob>(QUEUES.factCheck, async (job) => ({ factCheckId: await runFactCheck(job.data.itemId) }), { connection, concurrency: 1 }),

  // One bootstrap step at a time; a failure stops the run (its posts so far are kept).
  new Worker<BootstrapJob>(QUEUES.bootstrap, async (job) => {
    try {
      if (job.data.step === 'collect') await collectRun(job.data.runId);
      else await checkRun(job.data.runId);
    } catch (e) {
      await prisma.bootstrapRun.update({ where: { id: job.data.runId }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500), finishedAt: new Date() } });
      throw e;
    }
  }, { connection, concurrency: 1 }),

  // Stance for older posts (E162): small batched model calls, then every actor's stance is recounted.
  new Worker<StanceJob>(QUEUES.stance, async (job) => backfillStance(job.data, (p) => job.updateProgress(p)), { connection, concurrency: 1 }),

  // "Scan for issues" with AI: one run at a time (each is one model call).
  new Worker<ScanJob>(QUEUES.scan, async (job) => runAiScan(job.data.runId), { connection, concurrency: 1 }),

  // Community email: invitations and approved briefs, one at a time (provider rate limits).
  new Worker<CommunityJob>(QUEUES.community, async (job) => {
    if (job.data.kind === 'invite') {
      const s = await prisma.subscriber.findUnique({ where: { id: job.data.subscriberId } });
      if (!s || s.status !== 'INVITED') return { skipped: true };
      const r = await sendInvitation(s, job.data.inviter);
      if (r.sent) await prisma.subscriber.update({ where: { id: s.id }, data: { invitedAt: new Date() } });
      return r;
    }
    if (job.data.kind === 'daily') {
      // The daily brief as it stands now, with any corrections editors made since it was written.
      const d = await prisma.brief.findUnique({ where: { id: job.data.briefId } });
      if (!d || d.emailedAt) return { skipped: true };
      await prisma.brief.update({ where: { id: d.id }, data: { emailedAt: new Date() } }); // first: a retry never sends twice
      await emailBrief(d.id, 'DAILY');
      if (await getSetting<boolean>('email.briefs')) return { subscribers: await sendBriefToSubscribers(d, 'daily') };
      return { subscribers: 0 };
    }
    const b = await prisma.brief.findUnique({ where: { id: job.data.briefId } });
    if (!b?.approvedAt || b.communitySentAt) return { skipped: true };
    await prisma.brief.update({ where: { id: b.id }, data: { communitySentAt: new Date() } }); // first: a retry never sends twice
    const sent = await sendBriefToSubscribers(b, 'weekly');
    await prisma.brief.update({ where: { id: b.id }, data: { communitySentTo: sent } });
    return { sent };
  }, { connection, concurrency: 1 }),

  new Worker(QUEUES.scheduler, async (job) => {
    if (job.name === 'tick') {
      const due = await dueSources();
      for (const s of due) await enqueueCollect({ sourceId: s.id }, s.delayMs);
      await enqueueTriage({}); // catch up on anything left untriaged
      return { due: due.length };
    }
    if (job.name === 'brief-daily' || job.name === 'brief-weekly') {
      const kind = job.name === 'brief-daily' ? 'DAILY' : 'WEEKLY';
      const id = await buildBrief(kind, scheduledFor(job), { final: isLastAttempt(job) });
      await noteIfWithoutSummary(id);
      if (kind === 'DAILY') {
        // Emailed a while later, so editors can correct it first (Admin → Configuration → Email).
        await enqueueCommunity({ kind: 'daily', briefId: id }, (await dailyEmailDelayMin()) * 60_000);
      } else {
        await emailBrief(id, kind);
        await emailCommunity(id, kind);
      }
      return { id };
    }
    if (job.name === 'factcheck-sweep') return { queued: await sweepFactChecks() };
    if (job.name === 'fulltext-sweep') return { queued: await sweepFullText(), synopses: await sweepSynopses() };
    if (job.name === 'audio-sweep') return { documents: await sweepAudio(), transient: await sweepTransientAudio() };
    if (job.name === 'network') return { ...(await runNetwork({ startedById: (job.data as { userId?: string } | undefined)?.userId })), actors: await refreshAllActorStances() };
    return null;
  }, { connection, concurrency: 1 }),
];

function isLastAttempt(job: { attemptsMade: number; opts: { attempts?: number } }): boolean {
  return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

/** A brief published without the editor's summary (the model stayed unavailable): tell the admins, who can regenerate it. */
async function noteIfWithoutSummary(briefId: string) {
  const b = await prisma.brief.findUnique({ where: { id: briefId }, select: { title: true, markdown: true, itemCount: true } });
  if (!b || !b.itemCount || b.markdown.includes("## Editor's brief")) return;
  const admins = await prisma.user.findMany({ where: { status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } });
  await notify(admins.map((a) => a.id), { type: 'SYSTEM', title: `${b.title} went out without the editor’s summary`, body: 'The model was unavailable for every attempt. Open the brief and choose Regenerate.', href: `/briefs/${briefId}` });
}

/** Send a scheduled brief to members who opted in for that kind (Settings → Notifications). */
async function emailBrief(briefId: string, kind: 'DAILY' | 'WEEKLY') {
  const [brief, users] = await Promise.all([
    prisma.brief.findUniqueOrThrow({ where: { id: briefId } }),
    prisma.user.findMany({ where: { status: 'ACTIVE', ...(kind === 'DAILY' ? { emailBriefs: true } : { emailWeeklyBrief: true }) }, select: { email: true, unsubscribeToken: true } }),
  ]);
  if (!users.length || !(await getSetting<boolean>('email.briefs'))) return;
  // One message per recipient so addresses are never disclosed to each other, each with its own unsubscribe link.
  for (const u of users) {
    const mail = memberBriefEmail(brief.markdown, u, kind === 'DAILY' ? 'daily' : 'weekly');
    await sendEmail(u.email, brief.title, mail.markdown, { headers: mail.headers });
  }
}

/** Minutes between writing the daily brief and emailing it (0-360). */
async function dailyEmailDelayMin(): Promise<number> {
  return Math.min(Math.max((await settingNumber('email.dailyDelayMin')) ?? 60, 0), 360);
}

/** The weekly rollup waits for an editor before it reaches subscribers (E142). The daily brief goes out with its delayed job. */
async function emailCommunity(briefId: string, kind: 'DAILY' | 'WEEKLY') {
  if (kind === 'DAILY') return;
  const brief = await prisma.brief.findUniqueOrThrow({ where: { id: briefId } });
  const [subscribers, editors] = await Promise.all([
    prisma.subscriber.count({ where: { status: 'ACTIVE', weekly: true } }),
    prisma.user.findMany({ where: { status: 'ACTIVE', role: { in: ['EDITOR', 'ADMIN'] } }, select: { id: true } }),
  ]);
  if (subscribers) await notify(editors.map((e) => e.id), { type: 'SYSTEM', title: `${brief.title} is ready for the community list`, body: `Review it, edit if needed, and approve to send it to ${subscribers} subscriber${subscribers === 1 ? '' : 's'}.`, href: `/briefs/${brief.id}` });
}

for (const w of workers) {
  w.on('failed', (job, err) => log.warn({ queue: w.name, jobId: job?.id, err: err.message }, 'job failed'));
}

async function schedule() {
  const n = await syncSources().catch((e) => { log.warn({ err: (e as Error).message }, 'source sync failed'); return 0; });
  const kb = await syncKnowledge().catch((e) => { log.warn({ err: (e as Error).message }, 'knowledge sync failed'); return [] as string[]; });
  for (const documentId of kb) await enqueueKb({ documentId });
  const q = queue(QUEUES.scheduler);
  for (const s of SCHEDULES) if (s.everyMs) await q.upsertJobScheduler(s.key, { every: s.everyMs }, { name: s.key });
  await applyBriefSchedules(); // times come from Admin → Configuration
  log.info({ sources: n, kbPending: kb.length }, 'worker started; schedules registered');
}

// Heartbeat for the container healthcheck.
setInterval(() => writeFileSync('/tmp/worker-heartbeat', String(Date.now())), 30_000);
writeFileSync('/tmp/worker-heartbeat', String(Date.now()));

await schedule();
backfillClaims().catch((e) => log.warn({ err: (e as Error).message }, 'claim backfill failed'));
// Evidence for items triaged before snapshots existed. Items whose snapshot already failed are
// left alone: retrying them on every restart only hammers the archive with dead URLs.
prisma.item
  .findMany({ where: { snapshotAt: null, snapshotError: null, OR: [{ action: { in: ['REBUT', 'FLAG'] } }, { capturedById: { not: null } }] }, select: { id: true }, take: 200 })
  .then(async (rows) => { for (const r of rows) await enqueueSnapshot({ itemId: r.id }); })
  .catch((e) => log.warn({ err: (e as Error).message }, 'snapshot backfill failed'));

// Agent drafts for items routed before E120, highest score first (the daily cap applies).
prisma.item
  .findMany({
    where: { status: 'TRIAGED', reviewStatus: 'PENDING', action: { in: ['REBUT', 'FLAG', 'AMPLIFY'] }, drafts: { none: {} }, occurredAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    select: { id: true }, orderBy: { score: 'desc' }, take: 40,
  })
  .then(async (rows) => { for (const r of rows) await proposeDraft(r.id); })
  .catch((e) => log.warn({ err: (e as Error).message }, 'agent draft backfill failed'));

// Agent fact-checks for unverified Rebut items waiting from before E128 (the daily cap applies).
prisma.item
  .findMany({
    where: { status: 'TRIAGED', reviewStatus: 'PENDING', action: 'REBUT', veracity: 'UNVERIFIED', factChecks: { none: {} }, occurredAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
    select: { id: true }, orderBy: { score: 'desc' }, take: 60,
  })
  .then(async (rows) => { for (const r of rows) await proposeFactCheck(r.id); })
  .catch((e) => log.warn({ err: (e as Error).message }, 'fact-check backfill failed'));

async function shutdown() {
  log.info('shutting down');
  await Promise.all(workers.map((w) => w.close()));
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
