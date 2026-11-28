import { BookOpen, ExternalLink } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';

export default async function KnowledgeBasePage() {
  const docs = await prisma.kbDocument.findMany({
    include: { chunks: { orderBy: { ordinal: 'asc' } } },
    orderBy: [{ reliabilityTier: 'asc' }, { title: 'asc' }],
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clinical Knowledge Base"
        subtitle="Public sources only: EULAR RA recommendations, EMA product information (SmPC/EPAR), and curated PubMed syntheses with explicit license attribution."
      />

      <div className="space-y-4">
        {docs.map((d) => (
          <SectionPanel key={d.id} icon={BookOpen} title={d.title} text={d.citation}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <Badge cls="bg-primary/15 text-primary">{d.sourceType.replaceAll('_', ' ')}</Badge>
              <Badge cls="bg-muted text-muted-foreground">Tier {d.reliabilityTier}</Badge>
              <Badge cls="bg-muted text-muted-foreground">{d.chunks.length} passages</Badge>
              <span className="text-muted-foreground">License: {d.license}</span>
              {d.url && (
                <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  Source <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <div className="space-y-2">
              {d.chunks.map((c) => (
                <div key={c.id} className="rounded-lg border border-border bg-muted/25 p-3 text-xs">
                  <div className="mb-1 flex items-center justify-between font-medium text-foreground">
                    <span>{c.section ?? `Passage ${c.ordinal}`}</span>
                    {c.page && <span className="font-mono text-muted-foreground">p. {c.page}</span>}
                  </div>
                  <p className="leading-relaxed text-muted-foreground">{c.text}</p>
                </div>
              ))}
            </div>
          </SectionPanel>
        ))}
      </div>
    </div>
  );
}
