// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A little waveform for the Sound player. It rests in a soft, still shape
// when nothing plays, sways while a take plays, and fills in behind the
// playhead. The sway follows the playback rather than reading the audio
// itself, because routing a take through Web Audio can silence it when the
// file comes from another address.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThemeColors } from '../../lib/theme';
import { playedBars, waveLevel, waveShape, WAVE_BARS } from './sound-wave';

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function SoundWave({ colors, seed, media, height = 56 }: {
  colors: ThemeColors;
  /** Gives each take its own shape. */
  seed: string;
  /** The audio or video element playing the take; none for the empty player. */
  media?: HTMLMediaElement | null;
  height?: number;
}) {
  const shape = useMemo(() => waveShape(seed), [seed]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const [played, setPlayed] = useState(0);
  const [live, setLive] = useState(false);

  // Follow the element: playing or not, and how far along.
  useEffect(() => {
    setPlayed(0);
    setLive(false);
    if (!media) return;
    const sync = () => {
      setPlayed(playedBars(media.currentTime, media.duration));
      setLive(!media.paused && !media.ended);
    };
    const events = ['play', 'playing', 'pause', 'ended', 'timeupdate', 'seeked', 'loadedmetadata'] as const;
    events.forEach((e) => media.addEventListener(e, sync));
    sync();
    return () => events.forEach((e) => media.removeEventListener(e, sync));
  }, [media]);

  // While it plays, the bars sway; when it stops, they settle back.
  useEffect(() => {
    const settle = () => bars.current.forEach((el, i) => { if (el) el.style.transform = `scaleY(${shape[i]})`; });
    if (!live || reducedMotion()) { settle(); return; }
    let frame = 0;
    const tick = (now: number) => {
      const t = now / 1000;
      bars.current.forEach((el, i) => { if (el) el.style.transform = `scaleY(${waveLevel(shape[i], i, t)})`; });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); settle(); };
  }, [live, shape]);

  const resting = !media;
  return (
    <div className="flex w-full items-center gap-[3px]" style={{ height }} aria-hidden="true">
      {Array.from({ length: WAVE_BARS }, (_, i) => {
        const done = i < played;
        const mix = resting ? 28 : done ? 100 : live ? 55 : 38;
        return (
          <span key={i} ref={(el) => { bars.current[i] = el; }}
            className="h-full flex-1 rounded-full"
            style={{
              transform: `scaleY(${shape[i]})`,
              transition: live ? undefined : 'transform 300ms ease-out',
              willChange: 'transform',
              background: mix === 100 ? colors.accent : `color-mix(in srgb, ${colors.accent} ${mix}%, transparent)`,
            }} />
        );
      })}
    </div>
  );
}
