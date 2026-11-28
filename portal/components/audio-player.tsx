'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Gauge, Headphones, Loader2, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';

/**
 * The floating audio player (E185), adapted from savel-core's FloatingAudioPlayer. One track at a
 * time, kept playing across pages: the provider sits in the app layout. A "live" track is a
 * recording still being made: it plays as it arrives, so it cannot be skipped through yet.
 */
export type Track = { src: string; title: string; subtitle?: string; href?: string; live?: boolean };

type Ctx = { track: Track | null; play: (t: Track) => void; close: () => void };
const AudioPlayerContext = createContext<Ctx | null>(null);

export function useAudioPlayer(): Ctx {
  const c = useContext(AudioPlayerContext);
  if (!c) throw new Error('useAudioPlayer must be used inside AudioPlayerProvider');
  return c;
}

export function AudioPlayerProvider({ children }: { children: React.ReactNode }) {
  const [track, setTrack] = useState<Track | null>(null);
  const play = useCallback((t: Track) => setTrack(t), []);
  const close = useCallback(() => setTrack(null), []);
  return (
    <AudioPlayerContext.Provider value={{ track, play, close }}>
      {children}
      {track && <FloatingAudioPlayer key={track.src} track={track} onClose={close} />}
    </AudioPlayerContext.Provider>
  );
}

const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

function clock(s: number): string {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** Keyed by the track, so a new track starts from the defaults. Driven by the audio element's own events. */
function FloatingAudioPlayer({ track, onClose }: { track: Track; onClose: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const speedBox = useRef<HTMLDivElement>(null);
  // Close the speed slider on a press anywhere outside it. A full-screen catcher layer cannot do
  // this here: the player's backdrop blur makes "fixed" children cover the player, not the page.
  useEffect(() => {
    if (!speedOpen) return;
    const away = (e: PointerEvent) => { if (!speedBox.current?.contains(e.target as Node)) setSpeedOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [speedOpen]);
  const [error, setError] = useState<string | null>(null);
  // A recording still being made streams with no known length. WebKit (Safari, apps built on it)
  // treats such a stream as live radio: when it ends it reconnects, gets the recording from the
  // start and plays it on after the first pass, so the listener hears it again minutes later.
  // So once the finished file exists, the player switches to it at the same point (E202).
  const [src, setSrc] = useState(track.src);
  const resume = useRef<{ at: number; play: boolean } | null>(null);
  const unknownLength = !Number.isFinite(duration);
  useEffect(() => {
    if (!unknownLength) return;
    const timer = setInterval(async () => {
      const ctrl = new AbortController();
      try {
        // One byte is enough: the finished file answers with its length or a range; the live stream with neither.
        const r = await fetch(src, { headers: { Range: 'bytes=0-0' }, cache: 'no-store', signal: ctrl.signal });
        const finished = r.status === 206 || !!r.headers.get('content-length');
        ctrl.abort();
        const a = audio.current;
        if (!finished || !a) return;
        clearInterval(timer);
        resume.current = { at: a.currentTime, play: !a.paused };
        setSrc(`${track.src}${track.src.includes('?') ? '&' : '?'}whole=1`);
      } catch { /* try again shortly */ }
    }, 4000);
    return () => clearInterval(timer);
  }, [unknownLength, src, track.src]);
  const live = !!track.live && unknownLength;
  const seekable = Number.isFinite(duration) && duration > 0;

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setPlaying(false));
    else a.pause();
  };
  const skip = (by: number) => {
    const a = audio.current;
    if (a && seekable) a.currentTime = Math.max(0, Math.min(a.currentTime + by, duration));
  };
  const changeSpeed = (s: number) => {
    setSpeed(s);
    if (audio.current) audio.current.playbackRate = s;
  };

  return (
    <div role="region" aria-label="Audio player" className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card/95 shadow-2xl backdrop-blur-sm">
      <audio
        ref={audio}
        src={src}
        autoPlay
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setTime(0); }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onLoadedMetadata={(e) => {
          const a = e.currentTarget;
          setDuration(a.duration);
          a.playbackRate = speed;
          // Switched from the live stream to the finished file: carry on where it was.
          const r = resume.current;
          if (r) { a.currentTime = r.at; if (r.play) a.play().catch(() => setPlaying(false)); else a.pause(); }
        }}
        onError={() => { setWaiting(false); setPlaying(false); setError('The recording could not be played. Try again in a minute.'); }}
      />
      <div className="flex items-center gap-2 rounded-t-2xl bg-gradient-to-r from-primary/10 to-transparent p-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          {waiting && !error ? <Loader2 className="h-5 w-5 animate-spin" /> : <Headphones className={`h-5 w-5 ${playing ? 'animate-pulse' : ''}`} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{track.title}</div>
          <div className="truncate text-xs text-muted-foreground">
            {error ? <span className="text-destructive">{error}</span>
              : track.href ? <Link href={track.href} className="hover:text-primary hover:underline">{track.subtitle ?? 'Open'}</Link>
              : track.subtitle}
          </div>
        </div>
        <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
          {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
        </button>
        <button type="button" onClick={onClose} aria-label="Close player" className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      <div className="space-y-1.5 px-4 pt-1 pb-3">
        <input
          type="range"
          min={0}
          max={seekable ? duration : 1}
          step="any"
          value={seekable ? time : 0}
          disabled={!seekable}
          onChange={(e) => { const t = Number(e.target.value); if (audio.current) audio.current.currentTime = t; setTime(t); }}
          aria-label="Position"
          className="h-1.5 w-full cursor-pointer accent-[var(--primary)] disabled:cursor-default disabled:opacity-60"
        />
        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span className="w-16">{clock(time)}</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => skip(-15)} disabled={!seekable} aria-label="Back 15 seconds" title="Back 15 seconds" className="rounded p-1.5 hover:bg-muted hover:text-foreground disabled:opacity-40"><RotateCcw className="h-4 w-4" /></button>
            <div ref={speedBox} className="relative" onKeyDown={(e) => { if (e.key === 'Escape') setSpeedOpen(false); }}>
              <button type="button" onClick={() => setSpeedOpen(!speedOpen)} aria-haspopup="dialog" aria-expanded={speedOpen} aria-label={`Playback speed, ${speed}×`} title="Playback speed" className="inline-flex w-14 items-center justify-center gap-1 rounded p-1.5 hover:bg-muted hover:text-foreground"><Gauge className="h-3.5 w-3.5" />{speed}×</button>
              {speedOpen && (
                <>
                  <div role="dialog" aria-label="Playback speed" className="absolute bottom-full left-1/2 mb-2 w-56 -translate-x-1/2 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl">
                    <div className="mb-2 flex items-baseline justify-between text-xs"><span className="font-medium">Speed</span><span className="tabular-nums text-sm font-semibold">{speed}×</span></div>
                    <input
                      type="range"
                      min={0}
                      max={SPEEDS.length - 1}
                      step={1}
                      value={Math.max(0, SPEEDS.indexOf(speed))}
                      onChange={(e) => changeSpeed(SPEEDS[Number(e.target.value)])}
                      aria-label="Playback speed"
                      aria-valuetext={`${speed}×`}
                      autoFocus
                      className="w-full cursor-pointer accent-[var(--primary)]"
                    />
                    <div className="mt-1 flex justify-between text-[10px] text-muted-foreground tabular-nums"><span>{SPEEDS[0]}×</span><span>{SPEEDS.at(-1)}×</span></div>
                  </div>
                </>
              )}
            </div>
            <button type="button" onClick={() => skip(15)} disabled={!seekable} aria-label="Forward 15 seconds" title="Forward 15 seconds" className="rounded p-1.5 hover:bg-muted hover:text-foreground disabled:opacity-40"><RotateCw className="h-4 w-4" /></button>
          </div>
          <span className="w-16 text-right">{live ? 'Recording…' : seekable ? clock(duration) : '--:--'}</span>
        </div>
      </div>
    </div>
  );
}
