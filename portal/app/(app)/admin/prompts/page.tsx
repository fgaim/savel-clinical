import { revalidatePath } from 'next/cache';
import { Lock, MessageSquareText, RotateCcw, Save } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { audit } from '@/lib/audit';
import { clearPromptCache, listPrompts } from '@/lib/prompts';
import { ensureClinicalPromptsRegistered } from '@/clinical/prompts';
import { Badge, PageHeader, SectionPanel } from '@/components/ui';

export default async function AdminPromptsPage() {
  await requireAuth('ADMIN');
  ensureClinicalPromptsRegistered();

  const defs = listPrompts();
  const overrides = await prisma.promptOverride.findMany();
  const byKey = new Map(overrides.map((o) => [o.key, o]));

  async function saveOverride(formData: FormData) {
    'use server';
    const admin = await requireAuth('ADMIN');
    const key = String(formData.get('key') ?? '');
    const template = String(formData.get('template') ?? '').trim();
    if (!key || template.length < 30) return;

    const existing = await prisma.promptOverride.findUnique({ where: { key } });
    await prisma.promptOverride.upsert({
      where: { key },
      update: { template, version: (existing?.version ?? 0) + 1, updatedBy: admin.email },
      create: { key, template, version: 1, updatedBy: admin.email },
    });
    clearPromptCache();
    await audit(admin.id, 'prompt.override', `prompt:${key}`, { version: (existing?.version ?? 0) + 1 });
    revalidatePath('/admin/prompts');
  }

  async function resetOverride(formData: FormData) {
    'use server';
    const admin = await requireAuth('ADMIN');
    const key = String(formData.get('key') ?? '');
    await prisma.promptOverride.deleteMany({ where: { key } });
    clearPromptCache();
    await audit(admin.id, 'prompt.reset', `prompt:${key}`);
    revalidatePath('/admin/prompts');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        crumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Prompts' }]}
        title="Clinical Prompt Registry"
        subtitle="Admins can tune editable prompt templates; code-locked safety guardrails (citation rules & no-instruction policy) are always appended automatically."
      />

      <div className="space-y-4">
        {defs.map((d) => {
          const ov = byKey.get(d.key);
          return (
            <SectionPanel key={d.key} icon={MessageSquareText} title={d.label} text={d.description}>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <Badge cls="bg-secondary text-secondary-foreground font-mono">{d.key}</Badge>
                <Badge cls="bg-muted text-muted-foreground">v{ov ? `${d.version}-override.${ov.version}` : d.version}</Badge>
                {ov ? <Badge cls="bg-amber-500/15 text-amber-800 dark:text-amber-300">overridden by {ov.updatedBy ?? 'admin'}</Badge> : <Badge cls="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">code default</Badge>}
              </div>

              <form action={saveOverride} className="space-y-3">
                <input type="hidden" name="key" value={d.key} />
                <textarea name="template" rows={6} defaultValue={ov?.template ?? d.template} className="input font-mono text-xs" />
                {d.fixed && (
                  <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                    <div className="mb-1 flex items-center gap-1.5 font-semibold text-foreground">
                      <Lock className="h-3.5 w-3.5 text-primary" />
                      Code-Locked Safety Guardrail (read-only)
                    </div>
                    <p className="font-mono text-[11px] whitespace-pre-wrap text-muted-foreground">{d.fixed}</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn btn-primary text-xs"><Save className="h-3.5 w-3.5" />Save Override</button>
                  {ov && (
                    <button formAction={resetOverride} type="submit" className="btn text-xs">
                      <RotateCcw className="h-3.5 w-3.5" />Reset to Default
                    </button>
                  )}
                </div>
              </form>
            </SectionPanel>
          );
        })}
      </div>
    </div>
  );
}
