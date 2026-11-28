import { SlidersHorizontal, Bot, Workflow, Mail, ToggleRight, Wallet, Stethoscope } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { CONFIG_GROUPS } from '@/lib/config-groups';

const ICONS = { features: <ToggleRight />, models: <Bot />, budget: <Wallet />, pipeline: <Workflow />, clinical: <Stethoscope />, email: <Mail /> };

export default function ConfigLayout({ children }: { children: React.ReactNode }) {
  return (
    <SectionShell
      title="Configuration"
      subtitle="Platform settings. A value saved here overrides the environment; reset it to fall back."
      icon={<SlidersHorizontal />}
      items={CONFIG_GROUPS.map((g) => ({ href: `/admin/config/${g.slug}`, label: g.id, icon: ICONS[g.slug] }))}
      label="Configuration sections"
    >
      <div className="max-w-4xl">{children}</div>
    </SectionShell>
  );
}
