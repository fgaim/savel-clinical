import Link from 'next/link';
import { Rss, Newspaper, Search, MessageCircle, Send, Video, BookOpen, GraduationCap, PlaySquare, type LucideIcon } from 'lucide-react';
import { requireAuth } from '@/lib/require-auth';
import { createSource } from '@/app/actions';
import { PageHeader } from '@/components/ui';
import { Toast } from '@/components/toast';
import { SourceForm } from '@/components/source-form';
import { KIND_META, SOURCE_KINDS, YOUTUBE_CHANNEL, type SourceKind } from '@/lib/source-kinds';

const ICON: Record<SourceKind, LucideIcon> = { rss: Rss, gdelt: Newspaper, searxng: Search, reddit: MessageCircle, telegram: Send, youtube: Video, wikipedia: BookOpen, openalex: GraduationCap };
const CATEGORY: Record<SourceKind, string> = { rss: 'news', gdelt: 'news', searxng: 'social', reddit: 'social', telegram: 'social', youtube: 'social', wikipedia: 'reference', openalex: 'analysis' };
const ERRORS: Record<string, string> = { youtube: 'Could not find that YouTube channel. Use the channel’s link, such as https://www.youtube.com/@channelname, or its channel id link.', form: 'Some fields were missing or out of range. Check them and try again.', url: 'The feed address must be a full web address starting with http:// or https://.' };

/** Add a source: first pick what kind it is, then fill in what that kind needs. */
export default async function NewSource({ searchParams }: { searchParams: Promise<{ kind?: string; for?: string; error?: string }> }) {
  const [, sp] = await Promise.all([requireAuth('ADMIN'), searchParams]);
  const kind = SOURCE_KINDS.find((k) => k === sp.kind);
  const preset = kind === 'rss' && sp.for === 'youtube' ? YOUTUBE_CHANNEL : undefined;
  const kindLabel = kind ? (preset ? 'YouTube channel' : KIND_META[kind].label) : '';
  const crumbs = [{ label: 'Sources', href: '/admin/sources' }, ...(kind ? [{ label: 'Add source', href: '/admin/sources/new' }, { label: kindLabel }] : [{ label: 'Add source' }])];
  return (
    <>
      <PageHeader title={kind ? `Add a source: ${kindLabel}` : 'Add a source'} subtitle={kind ? 'Test it before adding to see what it would bring in.' : 'What kind of source is it?'} crumbs={crumbs} />
      {sp.error && <Toast variant="error">{ERRORS[sp.error] ?? 'That did not work.'}</Toast>}
      {kind ? (
        <section className="panel max-w-2xl p-5">
          <SourceForm kind={kind} create action={createSource} preset={preset}
            values={{ name: '', category: preset ? 'social' : CATEGORY[kind], tier: 2, main: '', query: '', timeRange: 'day', prefilter: true, maxItems: kind === 'youtube' ? 200 : 60, maxAgeDays: preset ? 7 : 3, intervalMinutes: 360 }} />
        </section>
      ) : (
        <ul className="grid max-w-4xl gap-3 sm:grid-cols-2">
          {SOURCE_KINDS.flatMap((k) => [
            { href: `/admin/sources/new?kind=${k}`, Icon: ICON[k], label: KIND_META[k].label, hint: KIND_META[k].hint },
            ...(k === 'youtube' ? [{ href: '/admin/sources/new?kind=rss&for=youtube', Icon: PlaySquare, label: 'YouTube channel', hint: 'Every new video from one channel, by its link.' }] : []),
          ]).map(({ href, Icon, label, hint }) => (
              <li key={href}>
                <Link href={href} className="panel flex h-full items-start gap-3 p-4 transition-colors hover:border-primary/50 hover:bg-muted/40">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
                  <span><span className="block font-medium">{label}</span><span className="block text-sm text-muted-foreground">{hint}</span></span>
                </Link>
              </li>
            ))}
        </ul>
      )}
    </>
  );
}
