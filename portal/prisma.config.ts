import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: './prisma/schema.prisma',
  migrations: {
    path: './prisma/migrations',
    seed: 'bun run prisma/seed.ts',
  },
  datasource: {
    // process.env directly so `prisma generate` works without a DB connection
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/placeholder',
  },
});
