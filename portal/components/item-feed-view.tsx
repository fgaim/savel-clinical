import Link from 'next/link';
import { STANCE_META } from '@/components/ui';
import { Layers, Search } from 'lucide-react';
import { AutoForm } from '@/components/auto-form';
import { SearchInput } from '@/components/search-input';

/**
 * Collapse items sharing a `storyKey` under the lead item when `clusterOn` is enabled (Spec §5.1).
 * Shared across Feed, Bookmarks, and Respond queues.
 */
export function groupItemsByStory<T extends { storyKey: string | null }>(
  items: T[],
  clusterOn: boolean,
): { lead: T; siblings: T[] }[] {
  if (!clusterOn) return items.map((it) => ({ lead: it, siblings: [] }));
  const byStory = new Map<string, T[]>();
  const out: { lead: T; siblings: T[] }[] = [];
  for (const it of items) {
    if (!it.storyKey) {
      out.push({ lead: it, siblings: [] });
      continue;
    }
    const existing = byStory.get(it.storyKey);
    if (existing) existing.push(it);
    else {
      const arr: T[] = [it];
      byStory.set(it.storyKey, arr);
      out.push({ lead: it, siblings: arr });
    }
  }
  return out.map((g) => ({ lead: g.lead, siblings: g.siblings.slice(1) }));
}

export function ClusterToggle({ href, active }: { href: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-pressed={active}
      className={`btn ${active ? 'border-primary/50 bg-primary/10 text-primary' : ''}`}
      title="Group syndicated reposts and related items into narrative clusters"
    >
      <Layers className="h-4 w-4" />Group stories
    </Link>
  );
}

export function ItemFilterBar({
  action,
  q,
  platform,
  platforms,
  lang,
  stance,
  stanceFilter = false,
  sort,
  sortOptions,
  hiddenInputs,
  clearHref,
}: {
  action: string;
  q?: string;
  platform?: string;
  platforms: { platform: string; _count: number }[];
  lang?: string;
  stance?: string;
  /** Show the stance filter (E131). */
  stanceFilter?: boolean;
  sort?: string;
  sortOptions: [string, string][];
  hiddenInputs?: Record<string, string | undefined>;
  clearHref?: string | null;
}) {
  return (
    <AutoForm className="panel mb-4 flex flex-wrap items-center gap-2 p-2" action={action}>
      {hiddenInputs &&
        Object.entries(hiddenInputs).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="relative min-w-56 flex-1">
        <Search className="absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
        <SearchInput className="input pl-9" type="search" name="q" placeholder="Search text, titles, accounts…" value={q} />
      </div>
      <select key={`p:${platform ?? ''}`} className="input w-auto" name="platform" defaultValue={platform ?? ''}>
        <option value="">All platforms</option>
        {platforms.map((p) => (
          <option key={p.platform} value={p.platform}>
            {p.platform} ({p._count})
          </option>
        ))}
      </select>
      <select key={`l:${lang ?? ''}`} className="input w-auto" name="lang" defaultValue={lang ?? ''}>
        <option value="">Any language</option>
        <option value="en">English</option>
        <option value="ti">Tigrinya</option>
        <option value="am">Amharic</option>
        <option value="ar">Arabic</option>
      </select>
      {stanceFilter && (
        <select key={`st:${stance ?? ''}`} className="input w-auto" name="stance" defaultValue={stance ?? ''} aria-label="Stance toward Eritrea">
          <option value="">Any stance</option>
          {Object.entries(STANCE_META).map(([v, m]) => <option key={v} value={v}>{m.label[0].toUpperCase() + m.label.slice(1)}</option>)}
        </select>
      )}
      <select key={`s:${sort ?? ''}`} className="input w-auto" name="sort" defaultValue={sort ?? ''}>
        {sortOptions.map(([val, label]) => (
          <option key={val} value={val}>
            {label}
          </option>
        ))}
      </select>
      {clearHref && (
        <Link href={clearHref} className="btn btn-ghost">
          Clear
        </Link>
      )}
    </AutoForm>
  );
}
