import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { setEmailBriefs, setEmailNotifications } from '@/app/actions';
import { BellRing, Mail } from 'lucide-react';
import { config } from '@/lib/config';
import { PushToggle } from '@/components/push-toggle';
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
  const user = await requireAuth();
  const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { emailBriefs: true, emailWeeklyBrief: true, emailNotifications: true } });
  return (
    <>
    <SectionPanel icon={Mail} title="Email" text="Everything appears under Notifications in erena. Choose what is also sent to your inbox; each email goes to you alone.">
      <div className="space-y-4">
        <Toggle action={setEmailNotifications} on={u.emailNotifications} title="Mentions and requests" text="When someone mentions you or asks you to look at an item." />
        <Toggle action={setEmailBriefs} kind="daily" on={u.emailBriefs} title="Daily brief" text="The situation brief, every morning." />
        <Toggle action={setEmailBriefs} kind="weekly" on={u.emailWeeklyBrief} title="Weekly digest" text="The week’s main events, once a week." />
      </div>
    </SectionPanel>
    <SectionPanel icon={BellRing} title="Phone and browser alerts" text="An alert on this device the moment triage sends an urgent post to Flag: incitement, dehumanization, or a high-significance attack. Turn it on separately on each phone or computer.">
      {config.push.enabled()
        ? <PushToggle publicKey={config.push.publicKey()} />
        : <p className="text-sm text-muted-foreground">Alerts are not set up on this server yet (an admin adds the push keys).</p>}
    </SectionPanel>
    </>
  );
}
