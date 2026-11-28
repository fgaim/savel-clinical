import { NextResponse, type NextRequest } from 'next/server';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { buildKnowledgeGraph, graphQuerySchema } from '@/lib/graph';

/** GET /api/network/graph — Interactive 2D/3D Network & Actor-Narrative Knowledge Graph data. */
export async function GET(req: NextRequest) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');

  const sp = req.nextUrl.searchParams;
  const parsed = graphQuerySchema.safeParse({
    days: sp.get('days') ?? undefined,
    mode: sp.get('mode') ?? undefined,
    stance: sp.get('stance') ?? undefined,
    action: sp.get('action') ?? undefined,
    focusEntityId: sp.get('focusEntityId') ?? undefined,
    focusNarrative: sp.get('focusNarrative') ?? undefined,
    maxNodes: sp.get('maxNodes') ?? undefined,
  });

  if (!parsed.success) {
    return apiError(400, 'invalid graph query', { issues: parsed.error.issues });
  }

  const payload = await buildKnowledgeGraph(parsed.data);
  return NextResponse.json(payload);
}
