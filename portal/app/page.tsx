import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight, ListChecks, Activity, Quote, ShieldCheck, Workflow, Database, Brain, Scale, Users, LineChart, HeartPulse, ClipboardCheck, MessagesSquare,
  CalendarCheck2, GitBranch, Lock, FileCheck2, Sparkles, Stethoscope, Building2, FlaskConical, Check,
} from 'lucide-react';
import { currentUser, homeFor } from '@/lib/require-auth';
import { Logo, Wordmark } from '@/components/logo';

export const dynamic = 'force-dynamic';

/**
 * The public home page (after Savel's landing, savel-core app/page.tsx): what Savel Clinical is
 * for, how it works, and the principles that make it trustworthy. Signed-in people go straight to
 * their own home.
 */
export default async function Home() {
  const me = await currentUser();
  if (me) redirect(homeFor(me.role));
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-teal-500/15 blur-[120px]" />
        <div className="absolute top-[40%] -right-40 h-[28rem] w-[28rem] rounded-full bg-sky-500/10 blur-[120px]" />
        <div className="absolute bottom-0 -left-40 h-[24rem] w-[24rem] rounded-full bg-emerald-400/10 blur-[120px]" />
      </div>

      <header className="sticky top-0 z-30 border-b border-border/40 bg-background/70 backdrop-blur-xl">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5"><Logo size={28} /><Wordmark className="text-lg" /></Link>
          <div className="flex items-center gap-1 sm:gap-2">
            <a href="#how" className="hidden px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline-flex">How it works</a>
            <a href="#product" className="hidden px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline-flex">Product</a>
            <a href="#trust" className="hidden px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline-flex">Trust</a>
            <Link href="/login" className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">Sign in<ArrowRight className="h-4 w-4" /></Link>
          </div>
        </nav>
      </header>

      <main className="relative z-10 flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-20 pb-16 text-center sm:px-6 sm:pt-28">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-3.5 py-1 text-xs font-medium text-primary motion-safe:animate-fade-in-up">
            <Sparkles className="h-3.5 w-3.5" />Clinical intelligence for chronic immune-mediated disease
          </span>
          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-semibold tracking-tight sm:text-6xl sm:leading-[1.1]">
            Know which patients need you,
            <span className="block bg-gradient-to-r from-teal-600 via-sky-500 to-emerald-500 bg-clip-text pb-[0.12em] text-transparent">and exactly why.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Savel Clinical assembles each patient’s years of notes, labs, scores and treatments into one timeline, and flags who may be under-treated,
            ready for a tapering review, or due for safety monitoring. Every flag shows its data, its rule and its guideline.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/login" className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-colors hover:bg-primary/90 sm:w-auto">Explore the demo<ArrowRight className="h-4 w-4" /></Link>
            <a href="#how" className="inline-flex w-full items-center justify-center rounded-full border border-border bg-card/60 px-6 py-3 text-sm font-semibold backdrop-blur transition-colors hover:bg-card sm:w-auto">How it works</a>
          </div>
          <p className="mt-6 text-xs text-muted-foreground">Starting with rheumatoid arthritis · built for Swedish rheumatology · research prototype on synthetic patients</p>

          {/* Product glimpse */}
          <div className="relative mx-auto mt-16 max-w-5xl">
            <div className="absolute -inset-4 rounded-3xl bg-gradient-to-r from-teal-500/20 via-sky-500/10 to-emerald-500/20 blur-2xl" aria-hidden />
            <div className="relative overflow-hidden rounded-2xl border border-border bg-card text-left shadow-2xl">
              <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2.5"><span className="h-2.5 w-2.5 rounded-full bg-red-400" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /><span className="ml-3 text-xs text-muted-foreground">Worklist · Dr. Astrid Lindholm</span></div>
              <div className="divide-y divide-border text-sm">
                {[
                  { sev: 'Red', cls: 'sev-red', title: 'Possible under-treatment: target not reached at 6 months', who: 'SYN-RA-0142 · 58 y · methotrexate 20 mg weekly', meta: 'DAS28-CRP 4.6 → 4.4 · R3 v1.0 · EULAR 2022' },
                  { sev: 'Red', cls: 'sev-red', title: 'Safety labs overdue (tocilizumab)', who: 'SYN-RA-0087 · 66 y · tocilizumab 162 mg weekly', meta: 'Last ALT 131 days ago · R6 · EMA SmPC' },
                  { sev: 'Amber', cls: 'sev-amber', title: 'Candidate for tapering review', who: 'SYN-RA-0311 · 49 y · adalimumab 40 mg every 2 weeks', meta: 'Remission 14 months · R4 · EULAR 2022' },
                  { sev: 'Amber', cls: 'sev-amber', title: 'Review glucocorticoid taper', who: 'SYN-RA-0029 · 71 y · prednisolone 5 mg daily', meta: '212 days continuous · R5' },
                ].map((r) => (
                  <div key={r.who} className="flex items-center gap-4 px-4 py-3">
                    <span className={`sev-pill ${r.cls} w-16 justify-center`}>{r.sev}</span>
                    <div className="min-w-0 flex-1"><div className="truncate font-medium">{r.title}</div><div className="truncate text-xs text-muted-foreground">{r.who}</div></div>
                    <div className="hidden text-xs text-muted-foreground md:block">{r.meta}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Problem */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-sm font-semibold tracking-wider text-primary uppercase">The problem</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Patients stay in care for life. Their story is scattered.</h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">Disease activity shifts; flares come after years of stability. Notes, labs, scores and treatment changes sit in different places, so clinicians rebuild the picture at every visit, in a few minutes per patient. Too little treatment lets joint damage progress; too much adds infection risk and cost. Guidelines say when to escalate and when to consider tapering. Knowing which patient needs that, and when, is the hard part.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                { icon: Activity, k: 'Treat to target', v: 'Escalate when remission or low activity is not reached in 3–6 months.' },
                { icon: Scale, k: 'Tapering review', v: 'In sustained remission, biologics may be tapered, not stopped.' },
                { icon: FlaskConical, k: 'Safety monitoring', v: 'Each drug has its own lab interval, easy to miss.' },
                { icon: Users, k: 'Limited time', v: 'A specialist sees hundreds of patients a year, a few minutes each.' },
              ].map((c) => (
                <div key={c.k} className="panel p-4"><c.icon className="h-5 w-5 text-primary" /><div className="mt-3 font-semibold">{c.k}</div><p className="mt-1 text-sm text-muted-foreground">{c.v}</p></div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-y border-border/60 bg-card/40 py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-center text-sm font-semibold tracking-wider text-primary uppercase">How it works</p>
            <h2 className="mx-auto mt-3 max-w-3xl text-center text-3xl font-semibold tracking-tight sm:text-4xl">Clinical logic on structured data. Language models only where language is.</h2>
            <div className="mt-12 grid gap-4 md:grid-cols-5">
              {[
                { icon: Database, t: 'One timeline', d: 'Visits, scores, labs, medications and notes, FHIR-aligned, per patient over years.' },
                { icon: Quote, t: 'Notes read', d: 'Facts extracted with their exact quote; conflicts with the record kept, never overwritten.' },
                { icon: ListChecks, t: 'Rules flag', d: 'Deterministic, versioned rules from EULAR and EMA concepts. No LLM decides a flag.' },
                { icon: Brain, t: 'Evidence cited', d: 'Briefs, explanations and answers cite every data point and guideline passage.' },
                { icon: ShieldCheck, t: 'Clinicians decide', d: 'Acknowledge, dismiss with a reason, comment, assign. Everything is audited.' },
              ].map((s, i) => (
                <div key={s.t} className="panel relative p-5">
                  <span className="absolute top-4 right-4 text-xs font-semibold text-muted-foreground/60 tabular-nums">0{i + 1}</span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500/15 to-sky-500/15 text-primary"><s.icon className="h-5 w-5" /></span>
                  <div className="mt-4 font-semibold">{s.t}</div>
                  <p className="mt-1 text-sm text-muted-foreground">{s.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Product */}
        <section id="product" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
          <p className="text-sm font-semibold tracking-wider text-primary uppercase">The product</p>
          <h2 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight sm:text-4xl">For the rheumatologist, the specialist nurse, the clinic, and the patient.</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: CalendarCheck2, t: 'Today', d: 'This week’s visits with their open flags and pre-visit briefs, new red flags, labs due and patient-reported data to review.' },
              { icon: ListChecks, t: 'Worklist', d: 'Patients by severity and recency, filtered by flag, drug class and region; acknowledge or snooze in bulk.' },
              { icon: LineChart, t: 'Patient 360', d: 'Disease activity across years with every treatment, dose change, lab and flag on one zoomable timeline.' },
              { icon: FileCheck2, t: 'Pre-visit brief', d: 'One page before the visit, every sentence linked to its source; unsupported claims are dropped and shown.' },
              { icon: MessagesSquare, t: 'Clinical assistant', d: 'Ask about a patient, the cohort or the evidence: answers cite data points and passages, and decline when unsupported.' },
              { icon: Building2, t: 'Cohort insights', d: 'Treat-to-target attainment, tapering-review opportunities and safety-monitoring compliance across the clinic.' },
              { icon: Scale, t: 'Rules studio', d: 'Thresholds as versioned configuration, backtested on the cohort and approved by a clinical lead.' },
              { icon: HeartPulse, t: 'Patient portal', d: 'Patients answer questionnaires and keep a symptom diary between visits; their care team sees it in the timeline.' },
              { icon: ClipboardCheck, t: 'Evaluation', d: 'Precision, recall and lead time of every rule, extraction quality, citation correctness, cost per patient.' },
            ].map((c) => (
              <div key={c.t} className="panel group p-5 transition-colors hover:border-primary/40">
                <c.icon className="h-5 w-5 text-primary" />
                <div className="mt-3 font-semibold">{c.t}</div>
                <p className="mt-1 text-sm text-muted-foreground">{c.d}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Trust */}
        <section id="trust" className="scroll-mt-20 border-y border-border/60 bg-gradient-to-br from-teal-950 via-slate-950 to-sky-950 py-20 text-white">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-sm font-semibold tracking-wider text-teal-300 uppercase">Built to be trusted</p>
            <h2 className="mt-3 max-w-4xl text-3xl font-semibold tracking-tight sm:text-4xl">Regulatory-ready habits from the first line of code.</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {[
                { icon: GitBranch, t: 'Versioned and traceable', d: 'Rules, prompts and models are versioned; every flag records the versions that produced it, and requirements trace to tests.' },
                { icon: Lock, t: 'Private by design', d: 'EU hosting, role-based access, two-factor sign-in, an append-only audit log, and model routing that can stay on local open-weight models.' },
                { icon: Stethoscope, t: 'Prompts, not prescriptions', d: 'Flags prompt clinician review ("consider a tapering review"); outputs phrased as treatment instructions are blocked.' },
              ].map((c) => (
                <div key={c.t} className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
                  <c.icon className="h-6 w-6 text-teal-300" />
                  <div className="mt-4 text-lg font-semibold">{c.t}</div>
                  <p className="mt-2 text-sm text-slate-300">{c.d}</p>
                </div>
              ))}
            </div>
            <div className="mt-12 grid gap-3 md:grid-cols-4">
              {[
                { s: 'Now', t: 'Research prototype', d: 'Synthetic cohort, full pipeline, evaluation built alongside.' },
                { s: 'Next', t: 'Registry validation', d: 'Research collaborations on real registry data.' },
                { s: 'Then', t: 'Clinic pilot', d: 'A pilot with a rheumatology clinic.' },
                { s: 'Goal', t: 'CE-marked software', d: 'MDR class IIa, IEC 62304, ISO 14971; more chronic diseases.' },
              ].map((r) => (
                <div key={r.t} className="rounded-xl border border-white/10 p-4">
                  <div className="text-xs font-semibold tracking-wider text-teal-300 uppercase">{r.s}</div>
                  <div className="mt-1 font-semibold">{r.t}</div>
                  <p className="mt-1 text-sm text-slate-400">{r.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">See it with a clinic’s worth of synthetic patients.</h2>
          <p className="mx-auto mt-4 max-w-2xl text-muted-foreground">Sign in as a rheumatologist, a specialist nurse, a clinical lead, an administrator or a patient. Every patient is synthetic; nothing is real.</p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/login" className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25 hover:bg-primary/90">Explore the demo<ArrowRight className="h-4 w-4" /></Link>
            <a href="mailto:hello@savel.ai?subject=Savel%20Clinical" className="inline-flex items-center rounded-full border border-border px-6 py-3 text-sm font-semibold hover:bg-card">Talk to us</a>
          </div>
          <ul className="mx-auto mt-10 grid max-w-2xl gap-2 text-left text-sm text-muted-foreground sm:grid-cols-2">
            {['1,000 synthetic RA patients, 2–10 years each', 'Rules R1–R12 with backtests and lead-time metrics', 'Notes in English and Swedish', 'Commercial or local open-weight models via one gateway'].map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x}</li>)}
          </ul>
        </section>
      </main>

      <footer className="relative z-10 border-t border-border/60 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span className="flex items-center gap-2"><Logo size={18} />Savel Clinical · Savel AI, Stockholm</span>
          <span className="flex items-center gap-1.5"><Workflow className="h-3.5 w-3.5" />Research prototype on synthetic data. Not a medical device; not for clinical use.</span>
        </div>
      </footer>
    </div>
  );
}
