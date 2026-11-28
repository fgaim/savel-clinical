/**
 * Assistant conversations (erena Warsay E191): who may read one, the branch that is shown, and the daily limit.
 */
import type { Role } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { getSetting, settingNumber } from '@/lib/settings';
import { roleHas } from '@/lib/roles';

export type ChatAccess = 'owner' | 'shared';

/** The owner, or any member once the owner shared it. */
export async function chatAccess(userId: string, conversationId: string): Promise<ChatAccess | null> {
  const c = await prisma.chatConversation.findUnique({ where: { id: conversationId }, select: { userId: true, sharedAt: true } });
  if (!c) return null;
  if (c.userId === userId) return 'owner';
  return c.sharedAt ? 'shared' : null;
}

export async function canReadMessage(userId: string, messageId: string): Promise<boolean> {
  const m = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: { conversationId: true } });
  return !!m && !!(await chatAccess(userId, m.conversationId));
}

type Node = { id: string; parentId: string | null; createdAt: Date };

/**
 * The thread shown: from the root, at each turn the newest reply. An edit or a regeneration adds a
 * newer sibling, so the latest version is the one read (older ones are kept).
 */
export function activePath<T extends Node>(messages: T[]): T[] {
  const children = new Map<string | null, T[]>();
  for (const m of messages) children.set(m.parentId, [...(children.get(m.parentId) ?? []), m]);
  const newest = (list: T[] | undefined) => list?.reduce((a, b) => (b.createdAt > a.createdAt || (b.createdAt.getTime() === a.createdAt.getTime() && b.id > a.id) ? b : a));
  const path: T[] = [];
  const seen = new Set<string>();
  let cur = newest(children.get(null));
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.push(cur);
    cur = newest(children.get(cur.id));
  }
  return path;
}

/** The messages from the root to `leafId`, oldest first. */
export function pathTo<T extends Node>(messages: T[], leafId: string): T[] {
  const byId = new Map(messages.map((m) => [m.id, m]));
  const path: T[] = [];
  let cur = byId.get(leafId);
  while (cur && path.length <= messages.length) {
    path.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path;
}

export const chatEnabled = () => getSetting<boolean>('features.assistant');

/** Messages a member may still send today (UTC); admins are not limited. */
export async function messagesLeftToday(user: { id: string; role: Role }): Promise<number> {
  if (roleHas(user.role, 'ADMIN')) return Infinity;
  const limit = (await settingNumber('chat.dailyMessages')) ?? 80;
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const sent = await prisma.chatMessage.count({ where: { role: 'USER', createdAt: { gte: day }, conversation: { userId: user.id } } });
  return Math.max(0, limit - sent);
}
