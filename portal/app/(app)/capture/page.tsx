import { cookies } from 'next/headers';
import { ClipboardPlus, Puzzle } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/require-auth';
import { capture, createApiToken, revokeApiToken } from '@/app/actions';
import { PageHeader } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { Ago } from '@/components/when';

export default async function Capture({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string; url?: string; token?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireAuth()]);
  const tokens = await prisma.apiToken.findMany({ where: { userId: user.id, scope: 'capture', revokedAt: null }, orderBy: { createdAt: 'desc' } });
  const fresh = sp.token ? (await cookies()).get('erena_token_flash')?.value : undefined;
  return (
    <>
      <PageHeader title="Add a post" subtitle="Found a post, article or comment that needs attention? Paste its link. It is saved as evidence, and the agents assess it like everything else." icon={ClipboardPlus} />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <form action={capture} className="panel space-y-4 p-5">
          {sp.error === 'url' && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">A link is required.</p>}
          {sp.error === 'extract' && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm">Couldn’t read that page automatically ({sp.msg}). Paste the text below and submit again.</p>}
          <label className="block space-y-1.5"><span className="text-sm font-medium">Link</span><input className="input" name="url" type="url" required defaultValue={sp.url} placeholder="https://x.com/…/status/…" /></label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Text <span className="font-normal text-muted-foreground">(optional)</span></span>
            <textarea className="input" name="text" rows={7} placeholder="For X, Facebook, TikTok and other sign-in-only posts, paste the post (and visible replies) here. Leave empty for articles: erena reads them itself." />
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5"><span className="text-sm font-medium">Author as shown <span className="font-normal text-muted-foreground">(optional)</span></span><input className="input" name="author" placeholder="Name or @handle" /></label>
            <label className="block space-y-1.5"><span className="text-sm font-medium">Why it matters <span className="font-normal text-muted-foreground">(optional)</span></span><input className="input" name="note" placeholder="A note for the team" /></label>
          </div>
          <SubmitButton className="btn btn-primary" pendingText="Extracting & capturing…">Capture</SubmitButton>
        </form>

        <details id="extension" className="panel h-fit p-5" open={!!sp.token || tokens.length > 0}>
          <summary className="flex cursor-pointer items-center gap-2 font-semibold"><Puzzle className="h-4 w-4 text-primary" />Capture from your browser <span className="text-xs font-normal text-muted-foreground">(optional)</span></summary>
          <div className="mt-3 space-y-3 text-sm">
            <p className="text-muted-foreground">If you often save posts from X, Facebook or TikTok, the erena browser extension captures the post you’re viewing (text, visible replies and a screenshot) in one click.</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Ask an admin for the <code>extension</code> folder, then in Chrome open Extensions → Developer mode → Load unpacked.</li>
              <li>Create a key below and paste it, with the Portal address, into the extension’s options.</li>
            </ol>
            {fresh && <div className="rounded-lg bg-primary/10 p-3">Your new key (shown once): <code className="mt-1 block break-all">{fresh}</code></div>}
            <form action={createApiToken} className="flex gap-2"><input className="input" name="name" placeholder="e.g. Laptop Chrome" /><button className="btn btn-primary shrink-0">Create key</button></form>
            {tokens.length > 0 && (
              <ul className="space-y-1.5">
                {tokens.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
                    <span className="min-w-0 truncate"><span className="font-medium">{t.name}</span> <span className="text-xs text-muted-foreground">· used <Ago date={t.lastUsedAt} /></span></span>
                    <form action={revokeApiToken}><input type="hidden" name="id" value={t.id} /><button className="text-xs text-muted-foreground hover:text-destructive">Revoke</button></form>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </div>
    </>
  );
}
