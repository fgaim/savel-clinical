import { NextResponse, type NextRequest } from 'next/server';
import { requireApiAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { apiError } from '@/lib/api-error';

/**
 * A member's profile photo (?size=sm: the 24 px thumbnail). Any signed-in member may see it:
 * Savel Clinical is a team workspace and photos appear beside comments and on flags. The URL carries a
 * version, so it can be cached for long.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'Unauthorized');
  const { id } = await params;
  const photo = await prisma.userPhoto.findUnique({ where: { userId: id }, select: { large: true, small: true } });
  if (!photo) return apiError(404, 'No profile photo');
  const body = req.nextUrl.searchParams.get('size') === 'sm' ? photo.small : photo.large;
  return new NextResponse(new Uint8Array(body), {
    headers: { 'Content-Type': 'image/webp', 'Content-Length': String(body.length), 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
  });
}
