import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { setEmailBriefs, setEmailNotifications } from '@/app/actions';
import { Mail } from 'lucide-react';
import { Badge, SectionPanel } from '@/components/ui';

function Toggle({ action, on, title, text, kind }: { action: (fd: FormData) => Promise<void>; on: boolean; title: string; text?: string; kind?: string }) {
  return (
    <form action={action} className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <input type="hidden" name="on" value={on ? '0' : '1'} />
      {kind && <input type="hidden" name="kind" value={kind} />}
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{title}</span>
        {on ? <Badge cls="bg-primary/15 text-primary">on</Badge> : <Badge cls="bg-muted text-muted-foreground">off</Badge>}
        {text && <span className="text-muted-foreground">{text}</span>}
      </span>
      <button className="btn">{on ? 'Turn off' : 'Turn on'}</button>
    </form>
  );
}

export default async function NotificationSettings() {
  const user = await requireAuth('NURSE');
  const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { emailBriefs: true, emailWeeklyBrief: true, emailNotifications: true } });
  return (
    <>
    <SectionPanel icon={Mail} title="Email" text="Everything appears under Notifications in Savel Clinical. Choose what is also sent to your inbox; each email goes to you alone.">
      <div className="space-y-4">
        <Toggle action={setEmailNotifications} on={u.emailNotifications} title="Mentions, assignments and red flags" text="When someone mentions you, assigns you a flag, or a red flag opens for one of your patients. Emails never contain patient details: they link to the app." />
        <Toggle action={setEmailBriefs} kind="weekly" on={u.emailWeeklyBrief} title="Weekly clinic brief" text="What changed across the cohort, every Monday." />
      </div>
    </SectionPanel>
    </>
  );
}
