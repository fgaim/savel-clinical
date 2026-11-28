import { notFound } from 'next/navigation';
import { getSetting } from '@/lib/settings';

/**
 * Every public page except the directory-removal link calls this: the public site exists only
 * when an admin turns it on. Removal stays reachable so people can always delete their entry.
 */
export async function requirePublicSite() {
  if (!(await getSetting<boolean>('public.siteEnabled'))) notFound();
}
