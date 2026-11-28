import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { Providers } from '@/app/providers';
import { TZ_COOKIE } from '@/lib/datetime';
import './globals.css';

// Same face as Savel; self-hosted by next/font, so the CSP is unaffected.
const sans = Plus_Jakarta_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-jakarta' });

export const metadata: Metadata = {
  title: { default: 'Savel Clinical — longitudinal care intelligence', template: '%s · Savel Clinical' },
  description: 'Clinical intelligence for the long-term care of chronic immune-mediated disease. Every flag explains itself.',
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning className={sans.variable}>
      <head>
        {/* The browser's timezone, so dates render in it on the server when the reader has not chosen one. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: `try{var z=encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);if(z&&document.cookie.indexOf('${TZ_COOKIE}='+z)<0)document.cookie='${TZ_COOKIE}='+z+';path=/;max-age=31536000;samesite=lax'}catch(e){}` }} />
      </head>
      <body className="min-h-screen font-sans">
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
