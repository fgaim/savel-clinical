'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Share2 } from 'lucide-react';
import type { GraphPayload } from '@/lib/graph';
import { KnowledgeGraph } from '@/components/graph/knowledge-graph';

/**
 * An actor's or narrative's graph, loaded when a reader opens it: the detail pages stay light (no
 * graph query, no graph data in the page) for everyone who only reads the posts.
 */
export function GraphOnDemand({ title, focus }: { title: string; focus: { focusEntityId: string } | { focusNarrative: string } }) {
  const [data, setData] = useState<GraphPayload | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');

  const open = async () => {
    setState('loading');
    try {
      const sp = new URLSearchParams({ days: '365', maxNodes: '60', ...focus });
      const res = await fetch(`/api/network/graph?${sp}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as GraphPayload);
      setState('idle');
    } catch {
      setState('error');
    }
  };

  return (
    <section className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <Link href="/network" className="text-xs text-primary hover:underline">Full network graph</Link>
      </div>
      {data ? (
        data.nodes.length > 1 ? (
          <KnowledgeGraph initialData={data} compact defaultView="2d" />
        ) : (
          <p className="panel p-4 text-sm text-muted-foreground">No connections in the last year.</p>
        )
      ) : (
        <div className="panel flex flex-wrap items-center gap-3 p-4 text-sm">
          <Share2 className="h-4 w-4 text-muted-foreground" />
          <span className="muted flex-1">Actors, narratives and claims connected here over the last year.</span>
          <button type="button" className="btn h-8 text-xs" onClick={open} disabled={state === 'loading'}>
            {state === 'loading' ? 'Loading…' : 'Show graph'}
          </button>
          {state === 'error' && <span className="w-full text-xs text-destructive">The graph could not be loaded. Try again.</span>}
        </div>
      )}
    </section>
  );
}
