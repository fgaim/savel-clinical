import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['pino', 'bullmq', 'ioredis', 'pg'],
  experimental: {
    // Knowledge-base PDF uploads (UN documents, arbitration awards) go through a server action.
    serverActions: { bodySizeLimit: '40mb' },
  },
};

export default nextConfig;
