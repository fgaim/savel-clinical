import Link from 'next/link';
import type { Heatmap } from '@/lib/actor-heatmap';
import { HEATMAP_DAYS } from '@/lib/actor-heatmap';

const short = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Actor × Narrative heatmap: rows are actors, columns narratives, each cell the posts that actor
 * made on that narrative in the window, shaded by count. A cell opens those posts in the Live Feed.
 */
export function ActorHeatmap({ map, hrefFor }: { map: Heatmap; hrefFor: (days: number) => string }) {
  return (
    <section id="heatmap" className="panel mb-8 scroll-mt-16 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-semibold">Actors and narratives</h2>
          <p className="muted text-xs">Which actors are driving which narratives: posts per actor and narrative over the last {map.days === 365 ? 'year' : `${map.days} days`}. The most active narratives and the actors posting most on them.</p>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-medium" role="group" aria-label="Heatmap window">
          {HEATMAP_DAYS.map((d) => (
            <Link key={d} href={hrefFor(d)} scroll={false} className={`rounded-md px-2.5 py-1 ${map.days === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {d === 365 ? '1 year' : `${d} days`}
            </Link>
          ))}
        </div>
      </div>
      {!map.actors.length ? (
        <p className="muted text-sm">No posts linked to an actor and a narrative in this window.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-0.5 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-card" />
                {map.narratives.map((n) => (
                  <th key={n.key} className="h-36 w-9 min-w-9 align-bottom font-normal">
                    <Link href={`/narratives/${encodeURIComponent(n.key)}`} title={`${n.title}: ${n.posts} posts`} className="inline-block max-h-36 rotate-180 overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground hover:text-primary [writing-mode:vertical-rl]">
                      {short(n.title)}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {map.actors.map((a, i) => (
                <tr key={a.id}>
                  <th className="sticky left-0 z-10 max-w-48 bg-card pr-2 text-right font-normal">
                    <Link href={`/entities/${a.id}`} title={`${a.name}: ${a.posts} posts on these narratives`} className="block truncate hover:text-primary">{a.name}</Link>
                  </th>
                  {map.cells[i].map((c, j) => {
                    const n = map.narratives[j];
                    if (!c.posts) return <td key={n.key} className="h-8 w-9 rounded-sm bg-muted/40" />;
                    // Shade by share of the busiest cell; never fainter than readable.
                    const alpha = 0.15 + 0.85 * (c.posts / map.max);
                    const label = `${a.name} on ${n.title}: ${c.posts} post${c.posts === 1 ? '' : 's'}${c.rebut ? `, ${c.rebut} to rebut` : ''}${c.flag ? `, ${c.flag} to flag` : ''}${c.amplify ? `, ${c.amplify} to amplify` : ''}`;
                    return (
                      <td key={n.key} className="h-8 w-9 p-0">
                        <Link
                          href={`/feed?story=${encodeURIComponent(n.key)}&entity=${encodeURIComponent(a.id)}`}
                          title={label}
                          aria-label={label}
                          className={`flex h-8 w-9 items-center justify-center rounded-sm tabular-nums hover:ring-2 hover:ring-primary ${alpha > 0.55 ? 'text-primary-foreground' : 'text-foreground'}`}
                          style={{ background: `color-mix(in oklab, var(--primary) ${Math.round(alpha * 100)}%, transparent)` }}
                        >
                          {c.posts}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
