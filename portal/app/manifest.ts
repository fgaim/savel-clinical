import type { MetadataRoute } from 'next';

/** Installable on a phone's home screen (the patient portal is used mostly on phones). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Savel Clinical',
    short_name: 'Savel Clinical',
    description: 'Longitudinal care intelligence for chronic immune-mediated disease',
    start_url: '/login',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f766e',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
