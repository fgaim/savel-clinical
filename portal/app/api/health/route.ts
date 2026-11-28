import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ok', service: 'savel-clinical-portal', syntheticOnly: true });
  } catch (e) {
    return NextResponse.json({ status: 'error', error: (e as Error).message }, { status: 503 });
  }
}
