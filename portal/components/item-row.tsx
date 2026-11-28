import Link from 'next/link';
import { ExternalLink, Quote, User, Clock, Languages, MessageSquare, FilePenLine, UserCheck, SearchCheck, ArrowBigUp, Reply } from 'lucide-react';
import type { Item, Source, Entity } from '@/generated/prisma/client';
import { ACTION_META, ActionBadge, FactCheckBadge, HarmBadge, StanceBadge, VeracityBadge, needsFactCheck } from '@/components/ui';
import { Ago } from '@/components/when';

type Row = Item & {
  source: Pick<Source, 'name'> | null;
  entity?: Pick<Entity, 'id' | 'displayName'> | null;
  /** Optional collaboration counts (queues and the dashboard include them). */
  _count?: { comments?: number; drafts?: number; assignees?: number; factChecks?: number; votes?: number; responses?: number };
};

const PLATFORM: Record<string, { label: string; cls: string }> = {
  x: { label: 'X', cls: 'bg-foreground text-background' },
  youtube: { label: 'YouTube', cls: 'bg-red-600 text-white' },
  facebook: { label: 'Facebook', cls: 'bg-blue-600 text-white' },
  instagram: { label: 'Instagram', cls: 'bg-pink-600 text-white' },
  tiktok: { label: 'TikTok', cls: 'bg-zinc-800 text-white' },
  reddit: { label: 'Reddit', cls: 'bg-orange-600 text-white' },
  telegram: { label: 'Telegram', cls: 'bg-sky-500 text-white' },
  wikipedia: { label: 'Wikipedia', cls: 'bg-zinc-500 text-white' },
  substack: { label: 'Substack', cls: 'bg-orange-500 text-white' },
  medium: { label: 'Medium', cls: 'bg-zinc-700 text-white' },
  document: { label: 'Document', cls: 'bg-muted text-foreground' },
  web: { label: 'Web', cls: 'bg-muted text-foreground' },
};

export function PlatformChip({ platform }: { platform: string }) {
  const p = PLATFORM[platform] ?? { label: platform, cls: 'bg-muted text-foreground' };
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${p.cls}`}>{p.label}</span>;
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Significance as five pips, so priority reads at a glance. */
function Pips({ n }: { n: number | null }) {
  if (n === null) return null;
  const lit = Math.round(n / 2);
  return (
    <span className="inline-flex items-center gap-0.5" title={`Significance ${n}/10`} aria-label={`Significance ${n} of 10`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={`h-1.5 w-3 rounded-full ${i <= lit ? 'bg-primary' : 'bg-muted'}`} />)}
    </span>
  );
}

/** The item card used by every list: feed, queues, claims, actors. `footer` holds list-specific actions. */
/** `corner`: a small control at the top right, beside the significance (e.g. Close in a queue). */
export function ItemRow({ it, footer, corner }: { it: Row; footer?: React.ReactNode; corner?: React.ReactNode }) {
  const action = it.finalAction ?? it.action;
  const accent = action ? ACTION_META[action].dot : 'bg-muted-foreground';
  const who = it.entity?.displayName ?? [it.authorName, it.authorHandle].filter(Boolean).join(' · ');
  return (
    <li className="panel relative overflow-hidden transition-colors hover:border-primary/40">
      <span className={`absolute inset-y-0 left-0 w-1 ${action && action !== 'NO_ACTION' ? accent : 'bg-transparent'}`} aria-hidden />
      <div className="p-4 pl-5">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <PlatformChip platform={it.platform} />
            <ActionBadge action={action} />
            {needsFactCheck(it) && <FactCheckBadge />}
            <HarmBadge harm={it.harm} />
            {action !== 'NO_ACTION' && <VeracityBadge v={it.veracity} />}
            <StanceBadge s={it.stance} quiet />
          </div>
          <span className="flex h-6 shrink-0 items-center gap-3 text-xs text-muted-foreground"><Pips n={it.significance} />{corner}</span>
        </div>
        <Link href={`/items/${it.id}`} className="mt-2 line-clamp-2 block text-[15px] leading-snug font-semibold hover:text-primary">{it.title || it.oneLiner || it.url}</Link>
        {it.oneLiner && it.oneLiner !== it.title && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{it.oneLiner}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="truncate">{it.source?.name ?? (it.capturedById ? 'Captured by analyst' : hostOf(it.url))}</span>
          {who && (it.entity ? <Link href={`/entities/${it.entity.id}`} className="flex items-center gap-1 hover:text-foreground"><User className="h-3 w-3" />{who}</Link> : <span className="flex items-center gap-1"><User className="h-3 w-3" />{who}</span>)}
          <span className="flex items-center gap-1"><Clock className="h-3 w-3" /><Ago date={it.occurredAt} /></span>
          {it.lang && it.lang !== 'en' && <span className="flex items-center gap-1"><Languages className="h-3 w-3" />{it.lang}</span>}
          {it.claims.length > 0 && <span className="flex items-center gap-1"><Quote className="h-3 w-3" />{it.claims.length} claim{it.claims.length === 1 ? '' : 's'}</span>}
          {!!it._count?.votes && <span className="flex items-center gap-1 text-primary" title="Editors who +1’d it: it needs action"><ArrowBigUp className="h-3 w-3" />+{it._count.votes}</span>}
          {!!it._count?.responses && <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400" title="Members who responded"><Reply className="h-3 w-3" />{it._count.responses} {it._count.responses === 1 ? 'response' : 'responses'}</span>}
          {!!it._count?.factChecks && <span className="flex items-center gap-1 text-sky-600 dark:text-sky-400"><SearchCheck className="h-3 w-3" />fact-check ready</span>}
          {!!it._count?.drafts && <span className="flex items-center gap-1 text-primary"><FilePenLine className="h-3 w-3" />draft ready</span>}
          {!!it._count?.comments && <span className="flex items-center gap-1"><MessageSquare className="h-3 w-3" />{it._count.comments}</span>}
          {!!it._count?.assignees && <span className="flex items-center gap-1"><UserCheck className="h-3 w-3" />{it._count.assignees}</span>}
          <a href={it.url} target="_blank" rel="noopener noreferrer" className="ml-auto flex items-center gap-1 hover:text-foreground">Original<ExternalLink className="h-3 w-3" /></a>
        </div>
      </div>
      {footer && <div className="border-t border-border bg-muted/30 px-5 py-3">{footer}</div>}
    </li>
  );
}
