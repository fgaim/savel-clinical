import type { MetadataRoute } from 'next';

/** A clinical workspace on synthetic data: nothing is crawled. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
