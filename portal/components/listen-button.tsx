'use client';

import { useState } from 'react';
import { Headphones, Loader2 } from 'lucide-react';
import { useAudioPlayer } from '@/components/audio-player';

/**
 * "Listen" (E185, E186): plays a brief or a draft read aloud. With no recording of its current text
 * yet, the first listener asks for one and hears it as it is made; everyone after plays the same file.
 * `audio` is the item's audio route (GET plays, POST asks); `hash`, when known, names a ready version.
 */
export function ListenButton({ audio, hash, ready = false, seconds = null, title, subtitle, href, label = 'Listen', iconOnly = false, className = 'btn' }: {
  audio: string; hash?: string; ready?: boolean; seconds?: number | null; title: string; subtitle?: string; href?: string; label?: string; iconOnly?: boolean; className?: string;
}) {
  const { track, play } = useAudioPlayer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playing = track?.src.startsWith(audio);

  async function listen() {
    setError(null);
    if (ready && hash) { play({ src: `${audio}?v=${hash}`, title, subtitle, href }); return; }
    setBusy(true);
    try {
      const res = await fetch(audio, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { status?: string; hash?: string; error?: string };
      if (!res.ok) { setError(body.error ?? 'The recording could not be started.'); return; }
      // The hash names the version (the finished file is cached by it); the live stream is never cached.
      play({ src: `${audio}?v=${body.hash ?? ''}${body.status === 'ready' ? '' : '&live=1'}`, title, subtitle, href, live: body.status !== 'ready' });
    } catch {
      setError('The recording could not be started.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="contents">
      <button type="button" onClick={listen} disabled={busy} className={`${className} ${iconOnly && playing ? 'bg-primary/10 text-primary' : ''}`} title={iconOnly ? (playing ? 'Playing' : 'Listen') : ready ? 'Play it read aloud' : 'Read it aloud: the first listen records it, in a few seconds'} aria-label={iconOnly ? 'Listen' : undefined}>
        {busy ? <Loader2 className={iconOnly ? 'h-3.5 w-3.5 animate-spin' : 'h-4 w-4 animate-spin'} /> : <Headphones className={iconOnly ? 'h-3.5 w-3.5' : 'h-4 w-4'} />}
        {!iconOnly && (playing ? 'Playing' : label)}
        {!iconOnly && ready && seconds ? <span className="text-xs font-normal opacity-70">{Math.max(1, Math.round(seconds / 60))} min</span> : null}
      </button>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
