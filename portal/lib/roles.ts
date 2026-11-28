import type { Role } from '@/generated/prisma/client';

/**
 * The roles and what each may do: the single source for the matrix in the Guide and in
 * Admin → Users. Each capability names the lowest role that has it (roles are cumulative);
 * the checks themselves are requireAuth()/hasRole() in the actions and pages, so keep the
 * two in step when either changes.
 */
export const ROLES: { role: Role; label: string; summary: string }[] = [
  { role: 'ANALYST', label: 'Analyst', summary: 'Monitors, captures, prepares responses and posts approved ones.' },
  { role: 'EDITOR', label: 'Editor', summary: 'Decides what goes out: reviews items and approves drafts.' },
  { role: 'ADMIN', label: 'Admin', summary: 'Runs the platform: configuration, sources and people.' },
];

export const roleLabel = (r: Role) => ROLES.find((x) => x.role === r)?.label ?? r;

export const ROLE_MATRIX: { area: string; rows: { can: string; min: Role; note?: string }[] }[] = [
  { area: 'Monitor', rows: [
    { can: 'Read the feed, queues, claims, narratives, networks, actors and briefs', min: 'ANALYST' },
    { can: 'Capture posts by link or with the browser extension', min: 'ANALYST' },
    { can: 'Follow watch topics', min: 'ANALYST' },
    { can: 'Pick items for the brief (must / consider)', min: 'ANALYST' },
  ] },
  { area: 'Respond', rows: [
    { can: 'Generate drafts, edit and discard them', min: 'ANALYST' },
    { can: 'Check where items belong: right queue, move to another, or ignore; re-run triage', min: 'EDITOR' },
    { can: 'Copy approved drafts, post them on other platforms and mark them posted', min: 'ANALYST' },
    { can: 'Approve drafts', min: 'EDITOR' },
    { can: 'Read and listen to articles; download them as PDF', min: 'ANALYST' },
    { can: 'Edit and approve articles, add their figures, check their links, export them as Markdown or HTML', min: 'EDITOR', note: 'Two-person rule: not an article you edited last' },
    { can: 'Publish articles on the optional public site, publish updates, log corrections and retract', min: 'EDITOR', note: 'Only when the public site is on. Two-person rule: not an article you approved' },
    { can: 'Connect their own AI assistant to erena (MCP) to research and submit articles', min: 'EDITOR', note: 'Submitted articles arrive as drafts for review' },
    { can: 'Publish fact-checks on the optional public site and issue corrections', min: 'EDITOR', note: 'Only when the public site is on. Two-person rule: not a draft you approved yourself' },
  ] },
  { area: 'Evidence', rows: [
    { can: 'Search and read the knowledge base', min: 'ANALYST' },
    { can: 'Add and re-ingest knowledge base documents', min: 'EDITOR' },
    { can: 'Ask the agent to fact-check a claim', min: 'ANALYST' },
    { can: 'Accept or reject the agent’s fact-checks', min: 'EDITOR' },
    { can: 'Set claim verdicts and status', min: 'EDITOR' },
    { can: 'Confirm, edit or dismiss actors and link their public accounts', min: 'EDITOR' },
    { can: 'Review coordination clusters and account flags; run network analysis', min: 'EDITOR', note: 'A flag needs two different editors to become active' },
  ] },
  { area: 'Admin Area', rows: [
    { can: 'See and set schedules; run collection, analysis or a brief on demand', min: 'ADMIN' },
    { can: 'Configuration: models, publishing, evidence, email, schedules', min: 'ADMIN' },
    { can: 'Sources: enable, disable and run collection', min: 'ADMIN' },
    { can: 'Users: invite, change roles, disable, reset passwords and two-factor', min: 'ADMIN' },
    { can: 'Community sign-ups: approve or remove', min: 'ADMIN' },
    { can: 'Evaluation, LLM spend and the audit log', min: 'ADMIN' },
  ] },
];

const RANK: Record<Role, number> = { ANALYST: 1, EDITOR: 2, ADMIN: 3 };
export const roleHas = (role: Role, min: Role) => RANK[role] >= RANK[min];
