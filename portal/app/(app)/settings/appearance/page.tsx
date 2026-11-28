import { Palette, Settings } from 'lucide-react';
import { SectionShell } from '@/components/section-nav';
import { SectionPanel } from '@/components/ui';
import { ThemePicker } from '@/components/theme-picker';

export default function AppearanceSettingsPage() {
  return (
    <SectionShell
      title="Settings"
      subtitle="Personalize your workspace appearance and preferences."
      icon={<Settings />}
      label="Settings navigation"
      items={[{ href: '/settings/appearance', label: 'Appearance', icon: <Palette /> }]}
    >
      <SectionPanel icon={Palette} title="Color Theme" text="Choose a light or dark clinical reading theme. Applied immediately and remembered in your browser.">
        <ThemePicker />
      </SectionPanel>
    </SectionShell>
  );
}
