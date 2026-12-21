// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The idea tiles across the top of a Sound composer: tinted with the theme's
// accent so they read as ideas, not settings, and built to look swipeable:
// the next tile peeks in, the far edge fades, and an arrow nudges the row on.

import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ListMusic, Play, Square } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';

const FADE = 'linear-gradient(to right, black 0, black calc(100% - 48px), transparent 100%)';

export function StarterRail({ colors, ideas, picked, onPick, samples = {} }: {
  colors: ThemeColors;
  ideas: string[];
  /** The idea in the prompt right now, if it came from here. */
  picked?: string;
  onPick: (idea: string) => void;
  /** Audition: a short sample to hear, by idea, where one is made. */
  samples?: Record<string, string>;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => { player.current?.pause(); }, []);
  const toggle = (idea: string) => {
    if (playing === idea) { player.current?.pause(); setPlaying(null); return; }
    player.current?.pause();
    const a = new Audio(samples[idea]);
    a.onended = () => setPlaying(null);
    player.current = a;
    setPlaying(idea);
    void a.play().catch(() => setPlaying(null));
  };
  const nudge = () => rail.current?.scrollBy({ left: rail.current.clientWidth * 0.7, behavior: 'smooth' });
  if (!ideas.length) return null;
  return (
    <div className={cn('border-b pb-2.5 pt-2', colors.panelBorder)}>
      <div className="mb-1.5 flex items-center justify-between px-3">
        <span className={cn('text-[10px] font-semibold uppercase tracking-[0.14em]', colors.textMuted)}>Ideas · swipe</span>
      </div>
      <div className="relative">
        <div ref={rail} className="scrollbar-hide flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-px-3 px-3 pr-12"
          style={{ maskImage: FADE, WebkitMaskImage: FADE }}>
          {ideas.map((idea) => {
            const on = picked === idea;
            return (
              <div key={idea} className="relative shrink-0 snap-start">
              <button type="button" onClick={() => onPick(idea)}
                className={cn('flex w-[9.5rem] flex-col items-start gap-1.5 rounded-2xl border p-2.5 text-left transition-transform active:scale-[0.97]', colors.textMain)}
                style={{
                  background: `color-mix(in srgb, ${colors.accent} ${on ? 28 : 14}%, transparent)`,
                  borderColor: `color-mix(in srgb, ${colors.accent} ${on ? 80 : 35}%, transparent)`,
                }}>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
                  <ListMusic className="h-3.5 w-3.5" />
                </span>
                <span className="line-clamp-2 text-xs font-medium leading-snug">{idea}</span>
              </button>
              {samples[idea] && (
                <button type="button" onClick={() => toggle(idea)} aria-label={playing === idea ? `Stop the sample of ${idea}` : `Hear a sample of ${idea}`}
                  className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full shadow"
                  style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
                  {playing === idea ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
              )}
              </div>
            );
          })}
        </div>
        <button type="button" onClick={nudge} aria-label="More ideas"
          className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full shadow-md"
          style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
