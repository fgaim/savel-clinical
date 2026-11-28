import { Palette } from 'lucide-react';
import { ThemePicker } from '@/components/theme-picker';
import { SectionPanel } from '@/components/ui';

export default function AppearanceSettings() {
  return (
    <SectionPanel icon={Palette} title="Theme" text="Choose how erena looks. Your choice applies straight away and is remembered on this device.">
      <ThemePicker />
    </SectionPanel>
  );
}
