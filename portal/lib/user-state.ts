/** How an account reads to admins: invited (no password yet), active, or deactivated. */
export type UserState = 'active' | 'invited' | 'deactivated';
export const userState = (u: { status: string; passwordHash: string | null }): UserState => (u.status !== 'ACTIVE' ? 'deactivated' : u.passwordHash ? 'active' : 'invited');
export const STATUS_BADGE: Record<UserState, string> = { active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', invited: 'bg-sky-500/15 text-sky-700 dark:text-sky-300', deactivated: 'bg-zinc-500/15 text-muted-foreground' };
