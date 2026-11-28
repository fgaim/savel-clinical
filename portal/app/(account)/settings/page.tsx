import { redirect } from 'next/navigation';

/** Old in-page anchors (#security, …) are client-side only; the first sub-page is the landing. */
export default function SettingsIndex() {
  redirect('/settings/profile');
}
