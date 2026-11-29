import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['pino', 'bullmq', 'ioredis', 'pg'],
  experimental: {
    // Knowledge-base PDF uploads (guidelines, product information) go through a server action.
    serverActions: { bodySizeLimit: '40mb' },
  },
};

export default nextConfig;
