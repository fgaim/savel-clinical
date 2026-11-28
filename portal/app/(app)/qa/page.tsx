import { revalidatePath } from 'next/cache';
import { MessageSquareText, Send } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { loadPatientSnapshot } from '@/clinical/db-sync';
import { answerClinicalQuestion } from '@/clinical/qa/assistant';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';
import { Markdown } from '@/components/markdown';
import type { Prisma } from '@/generated/prisma/client';

export default async function EvidenceQaPage({
  searchParams,
}: {
  searchParams: Promise<{ patientId?: string; conversationId?: string }>;
}) {
  const user = await requireAuth('CLINICIAN');
  const sp = await searchParams;
  const patient = sp.patientId ? await prisma.patient.findUnique({ where: { id: sp.patientId } }) : null;

  const conversation = sp.conversationId
    ? await prisma.chatConversation.findFirst({
        where: { id: sp.conversationId, userId: user.id },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      })
    : await prisma.chatConversation.findFirst({
        where: { userId: user.id, patientId: patient?.id ?? null },
        orderBy: { updatedAt: 'desc' },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });

  async function askQuestion(formData: FormData) {
    'use server';
    const me = await requireAuth('CLINICIAN');
    const question = String(formData.get('question') ?? '').trim();
    const patientId = String(formData.get('patientId') ?? '').trim() || null;
    if (!question) return;

    let convId = String(formData.get('conversationId') ?? '').trim();
    if (!convId) {
      const created = await prisma.chatConversation.create({
        data: { userId: me.id, patientId, title: question.slice(0, 60) },
      });
      convId = created.id;
    }

    await prisma.chatMessage.create({ data: { conversationId: convId, role: 'USER', content: question } });

    const snap = patientId ? await loadPatientSnapshot(patientId) : null;
    const res = await answerClinicalQuestion(question, { patient: snap, useLlm: true });

    await prisma.chatMessage.create({
      data: {
        conversationId: convId,
        role: 'ASSISTANT',
        content: res.answer,
        model: res.model,
        citations: res.citations as unknown as Prisma.InputJsonValue,
      },
    });
    await audit(me.id, 'qa.asked', patientId ? `patient:${patientId}` : 'kb:general', {
      supported: res.supported,
      citations: res.citations.length,
      model: res.model,
    });
    revalidatePath('/qa');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evidence Q&A"
        subtitle={
          patient
            ? `Scoped to synthetic patient ${patient.givenName} ${patient.familyName} (${patient.syntheticId}) + public clinical knowledge base.`
            : 'Ask clinical guideline or drug-safety questions grounded in EULAR, EMA SmPC, and PubMed passages. Declines when unsupported.'
        }
      />

      <SectionPanel icon={MessageSquareText} title="Source-Grounded Clinical Q&A">
        <div className="mb-4 space-y-4">
          {!conversation || conversation.messages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Try asking: <em>&ldquo;When does EULAR recommend considering bDMARD tapering?&rdquo;</em> or <em>&ldquo;What routine safety labs are required for methotrexate?&rdquo;</em>
            </div>
          ) : (
            conversation.messages.map((m) => {
              const cites = (m.citations ?? []) as { ref: string; title: string; citation: string; url: string }[];
              return (
                <div
                  key={m.id}
                  className={`rounded-xl border p-4 text-sm ${
                    m.role === 'USER' ? 'ml-8 border-primary/30 bg-primary/5' : 'mr-8 border-border bg-muted/25'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                    <strong>{m.role === 'USER' ? 'Clinician' : 'Evidence Assistant'}</strong>
                    {m.model && <Badge cls="bg-muted text-muted-foreground">{m.model}</Badge>}
                  </div>
                  <div className="prose prose-sm max-w-none dark:prose-invert">
                    <Markdown>{m.content}</Markdown>
                  </div>
                  {cites.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2">
                      {cites.map((c) => (
                        <a key={c.ref} href={c.url} target="_blank" rel="noreferrer" className="rounded border border-border bg-card px-2 py-0.5 text-[11px] hover:border-primary">
                          <span className="font-mono font-semibold text-primary">{c.ref}</span> {c.citation.slice(0, 60)}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <form action={askQuestion} className="flex gap-2">
          <input type="hidden" name="patientId" value={patient?.id ?? ''} />
          <input type="hidden" name="conversationId" value={conversation?.id ?? ''} />
          <input
            name="question"
            required
            className="input flex-1"
            placeholder="Ask a question grounded in EULAR guidelines, EMA SmPC, and PubMed..."
          />
          <button type="submit" className="btn btn-primary">
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </SectionPanel>
    </div>
  );
}
