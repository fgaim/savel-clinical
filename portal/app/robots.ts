import type { MetadataRoute } from 'next';
import { getSetting } from '@/lib/settings';

export const dynamic = 'force-dynamic';

/** Nothing is crawled, except the public site when it is switched on. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const publicSite = await getSetting<boolean>('public.siteEnabled');
  return { rules: publicSite ? [{ userAgent: '*', allow: '/p', disallow: '/' }] : [{ userAgent: '*', disallow: '/' }] };
}
