import { Markdown } from '@/components/markdown';
import { Expandable } from '@/components/expandable';
import { Ago } from '@/components/when';
import { FULLTEXT_PLATFORMS, SNIPPET_CHARS, unreadableReason, wantsFullText } from '@/lib/pipeline/fulltext';
import type { Item } from '@/generated/prisma/client';

/** A YouTube video's id, for the privacy-enhanced player. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.)/, '');
    const id = host === 'youtu.be' ? u.pathname.slice(1) : host === 'youtube.com' ? (u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]) : null;
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const COLLAPSE_CHARS = 2500;

/** What the collected text is, when we have no full text: a capture, the post itself, or a search snippet. */
function textLabel(it: Item): string {
  if (it.capturedById) return 'Captured text';
  return FULLTEXT_PLATFORMS.includes(it.platform) && it.text.length < SNIPPET_CHARS ? 'Search snippet' : 'Post text';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

/**
 * The post itself, before anything we make of it (E208): who said it and when, a neutral synopsis,
 * and the full text read from its page, rendered from Markdown (never the page's own HTML). When
 * all we hold is the search snippet, the panel says so and why.
 */
export function ItemPost({ it, isRootUrl }: { it: Item; isRootUrl: boolean }) {
  const author = [it.authorName, it.authorHandle].filter(Boolean).join(' · ');
  const video = it.platform === 'youtube' ? youtubeId(it.url) : null;
  const fetching = !it.body && wantsFullText(it);
  return (
    <section className="panel p-4" aria-label="Post">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-semibold">Post</h2>
        <div className="flex gap-3 text-xs">
          <a className="underline hover:text-foreground" href={it.url} target="_blank" rel="noopener noreferrer" title={isRootUrl ? 'Only the site’s front page was recorded' : 'Original post'}>Original ↗</a>
          {it.archiveUrl && <a className="muted underline hover:text-foreground" href={it.archiveUrl} target="_blank" rel="noopener noreferrer">Archive ↗</a>}
        </div>
      </div>
      <p className="muted mt-0.5 text-xs">
        {author || 'Author not stated'} · {it.platform}{it.lang ? ` · ${it.lang}` : ''} · {it.publishedAt ? <>Published <Ago date={it.occurredAt} /></> : <>Collected <Ago date={it.collectedAt} /></>}
      </p>
      {it.title && <p className="mt-3 font-medium leading-snug">{it.title}</p>}
      {it.synopsis && (
        <div className="mt-2">
          <span className="label">Synopsis</span>
          <p className="mt-0.5 text-sm leading-relaxed">{it.synopsis}</p>
        </div>
      )}
      {video && (
        <iframe
          className="mt-3 aspect-video w-full rounded-lg border border-border"
          src={`https://www.youtube-nocookie.com/embed/${video}`}
          title={it.title || 'Video'}
          loading="lazy"
          allow="encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allowFullScreen
        />
      )}

      <div className="mt-3 rounded-lg border border-border bg-[var(--panel-2)] p-3">
        <div className="label mb-1.5">
          {it.body ? <>Full text{it.bodyUrl && <> · Source: <a className="normal-case underline" href={it.bodyUrl} target="_blank" rel="noopener noreferrer">{hostOf(it.bodyUrl)} ↗</a></>}</> : it.text ? textLabel(it) : 'Text'}
        </div>
        {it.body ? (
          it.body.length > COLLAPSE_CHARS ? (
            <Expandable label={`Show full text (${it.body.length.toLocaleString()} characters)`}><Markdown>{it.body}</Markdown></Expandable>
          ) : (
            <Markdown>{it.body}</Markdown>
          )
        ) : it.text ? (
          it.text.length > 1800 ? (
            <Expandable label={`Show full text (${it.text.length.toLocaleString()} characters)`}><p className="text-sm leading-relaxed whitespace-pre-wrap">{it.text}</p></Expandable>
          ) : (
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{it.text}</p>
          )
        ) : (
          <p className="muted text-sm">No text captured.</p>
        )}
        <p className="muted mt-2 border-t border-border pt-2 text-xs">
          {it.body
            ? 'Extracted from the source page. Wording is the author’s; layout may differ from the original.'
            : fetching
              ? 'Search snippet only. Full-text retrieval in progress.'
              : it.bodyError
                ? `Search snippet only. Full text unavailable: ${unreadableReason(it.bodyError)}.`
                : it.text.length < 400 && !video
                  ? 'May be incomplete. See the original post.'
                  : 'Text as collected.'}
        </p>
        {it.parentUrl && <p className="muted mt-2 text-xs">In reply to <a className="underline" href={it.parentUrl} target="_blank" rel="noopener noreferrer">{it.parentUrl}</a></p>}
        {it.analystNote && <p className="mt-2 border-t border-border pt-2 text-xs"><span className="font-semibold">Analyst note:</span> {it.analystNote}</p>}
      </div>
    </section>
  );
}
