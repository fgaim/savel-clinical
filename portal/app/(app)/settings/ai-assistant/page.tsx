import Link from 'next/link';
import { cookies } from 'next/headers';
import { Bot, KeyRound, ListChecks } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { KEY_LIFETIMES } from '@/lib/api-tokens';
import { config } from '@/lib/config';
import { requireAuth } from '@/lib/require-auth';
import { createAssistantKey, revokeApiToken } from '@/app/actions';
import { CopyButton } from '@/components/copy-button';
import { SectionPanel } from '@/components/ui';
import { Ago, When } from '@/components/when';

/**
 * Connect your own AI assistant to erena (E169): a key for the MCP server, and how to set it up.
 * For long-form work that needs a stronger model than erena runs day to day.
 */
export default async function AssistantSettings({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth('EDITOR')]);
  const keys = await prisma.apiToken.findMany({ where: { userId: user.id, scope: 'mcp', revokedAt: null }, orderBy: { createdAt: 'desc' } });
  const fresh = sp.token ? (await cookies()).get('erena_token_flash')?.value : undefined;
  const url = `${config.appUrl()}/api/mcp`;
  const key = fresh ?? '<your key>';
  const claudeCode = `claude mcp add --transport http erena ${url} --header "Authorization: Bearer ${key}"`;
  const json = JSON.stringify({ mcpServers: { erena: { type: 'http', url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
  return (
    <>
      <SectionPanel icon={Bot} title="Use erena from your AI assistant" text="For articles, op-eds and research pieces that need a stronger model than erena runs every day.">
        <div className="space-y-3 text-sm">
          <p>Your AI assistant (Claude, Codex or any tool that speaks MCP) can read what erena knows: posts with their verdicts, fact-checks and their evidence, narratives, actors, briefs and the knowledge base. Ask it to write; it files the piece back here as a draft, and an editor approves it before anyone posts it.</p>
          <p className="text-muted-foreground">What it sees is what you see in erena, without the team’s comments, notes or names, and without the community directory. Your assistant’s provider receives what it reads, so use one you trust.</p>
        </div>
      </SectionPanel>

      <SectionPanel icon={KeyRound} title="Your keys" text="A key works only for the AI assistant connection, not for the browser extension. Revoke one you no longer use.">
        <div className="space-y-3 text-sm">
          {fresh && (
            <div className="space-y-2 rounded-lg bg-primary/10 p-3">
              <p>Your new key, shown once. Copy it now:</p>
              <code className="block break-all">{fresh}</code>
              <CopyButton text={fresh} label="Copy key" />
            </div>
          )}
          <form action={createAssistantKey} className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1" name="name" placeholder="e.g. Claude Code on my laptop" />
            <select className="input w-auto" name="days" defaultValue="90" aria-label="Expires">
              {KEY_LIFETIMES.map((d) => <option key={d} value={d}>{d ? `Expires in ${d} days` : 'Never expires'}</option>)}
            </select>
            <button className="btn btn-primary shrink-0">Create key</button>
          </form>
          {keys.length > 0 && (
            <ul className="space-y-1.5">
              {keys.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
                  <span className="min-w-0 truncate"><span className="font-medium">{t.name}</span> <span className="text-xs text-muted-foreground">· {t.prefix}… · {t.lastUsedAt ? <>used <Ago date={t.lastUsedAt} /></> : 'not used yet'} · {t.expiresAt ? (t.expiresAt < new Date() ? 'expired' : <>expires <When date={t.expiresAt} /></>) : 'never expires'}</span></span>
                  <form action={revokeApiToken}><input type="hidden" name="id" value={t.id} /><button className="text-xs text-muted-foreground hover:text-destructive">Revoke</button></form>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionPanel>

      <SectionPanel icon={ListChecks} title="Set it up" text="Once per computer.">
        <div className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <p className="font-medium">Claude Code: run this in a terminal</p>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs"><code>{claudeCode}</code></pre>
            <CopyButton text={claudeCode} label="Copy command" />
          </div>
          <div className="space-y-1.5">
            <p className="font-medium">Other assistants: add this to their MCP settings</p>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs"><code>{json}</code></pre>
            <CopyButton text={json} label="Copy settings" />
          </div>
          <div className="space-y-1.5">
            <p className="font-medium">Then ask, for example</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>“Use erena’s research pack on the Assab narrative and write a 1,200-word op-ed answering it, citing the original sources.”</li>
              <li>“Read this week’s erena briefs and draft a letter to the editor answering the most-shared false claim.”</li>
              <li>“Submit it to erena as an article on the post it answers.”</li>
            </ul>
            <p className="text-muted-foreground">The full guide, with the writing steps, standards and troubleshooting: <Link href="/guide/ai-assistant" className="text-primary hover:underline">Guide → Your AI assistant</Link>.</p>
          </div>
        </div>
      </SectionPanel>
    </>
  );
}
