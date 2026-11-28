import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { version } from '@/package.json';

export const dynamic = 'force-dynamic';

/** Liveness for Docker and Traefik; `version` lets a release be confirmed as live (erena-release). */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ok', version });
  } catch {
    return NextResponse.json({ status: 'db_unavailable', version }, { status: 503 });
  }
}
