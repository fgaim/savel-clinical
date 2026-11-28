import { z } from 'zod';
import { requireApiAuth } from '@/lib/require-auth';
import { apiError } from '@/lib/api-error';
import { confirmProposal } from '@/lib/warsay/actions';

/** The member confirms an action Warsay proposed in an answer (E191). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiAuth();
  if (!user) return apiError(401, 'unauthorized');
  const body = z.object({ proposalId: z.string().max(10) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return apiError(400, 'invalid request');
  const { id } = await params;
  const r = await confirmProposal({ id: user.id, name: user.name, role: user.role }, id, body.data.proposalId);
  return r.ok ? Response.json(r) : apiError(404, r.error);
}
