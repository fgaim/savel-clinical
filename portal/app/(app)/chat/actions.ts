'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { Prisma } from '@/generated/prisma/client';
import { requireAuth } from '@/lib/require-auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { chatEnabled } from '@/lib/assistant/conversations';

const About = z.object({ kind: z.enum(['patient', 'flag']), id: z.string().min(1).max(80), label: z.string().max(200) });

/**
 * A new chat, optionally about the page it was opened from ("Ask the assistant"), and optionally with its
 * first question, which the chat page asks as it opens.
 */
export async function startChat(formData: FormData) {
  const user = await requireAuth();
  if (!(await chatEnabled())) redirect('/today');
  const about = formData.get('aboutKind') ? About.safeParse({ kind: formData.get('aboutKind'), id: formData.get('aboutId'), label: String(formData.get('aboutLabel') ?? '').slice(0, 200) }) : null;
  const ask = String(formData.get('ask') ?? '').trim().slice(0, 20_000);
  const c = await prisma.chatConversation.create({
    data: { userId: user.id, ...(about?.success ? { about: about.data as Prisma.InputJsonValue, patientId: about.data.kind === 'patient' ? about.data.id : null, title: about.data.label.length > 90 ? `${about.data.label.slice(0, 90).replace(/\s+\S*$/, '')}…` : about.data.label } : {}) },
    select: { id: true },
  });
  redirect(`/chat/${c.id}${ask ? `?ask=${encodeURIComponent(ask)}` : ''}`);
}

async function own(id: string) {
  const user = await requireAuth();
  const c = await prisma.chatConversation.findFirst({ where: { id, userId: user.id }, select: { id: true, sharedAt: true } });
  if (!c) redirect('/chat');
  return { user, c };
}

export async function renameChat(id: string, title: string) {
  const { c } = await own(id);
  const t = title.trim().slice(0, 120);
  if (!t) return;
  await prisma.chatConversation.update({ where: { id: c.id }, data: { title: t } });
  revalidatePath('/chat', 'layout');
}

/** Share read-only with the care team (a link), or stop sharing. */
export async function setChatShared(id: string, shared: boolean) {
  const { user, c } = await own(id);
  await prisma.chatConversation.update({ where: { id: c.id }, data: { sharedAt: shared ? (c.sharedAt ?? new Date()) : null } });
  await audit(user.id, shared ? 'chat.share' : 'chat.unshare', `chat:${c.id}`);
  revalidatePath(`/chat/${c.id}`);
}

export async function deleteChat(formData: FormData) {
  const { user, c } = await own(String(formData.get('id')));
  await prisma.chatConversation.delete({ where: { id: c.id } });
  await audit(user.id, 'chat.delete', `chat:${c.id}`);
  redirect('/chat');
}
