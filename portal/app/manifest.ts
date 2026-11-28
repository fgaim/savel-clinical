import type { MetadataRoute } from 'next';

/** Installable on a phone's home screen, which iOS requires before it allows push alerts (E158). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'erena.fyi',
    short_name: 'erena',
    description: 'Eritrea-first monitoring and response',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#15803d',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
