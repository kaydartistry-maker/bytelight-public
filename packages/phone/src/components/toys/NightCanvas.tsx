// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The night page, and the owner's finger on it.
import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { NightPage, type Playing } from './night-page';
import { readColors, type ToyColors } from './toy-look';

export interface Live { level: number; playing: Playing | null }

interface Props {
  /** Read every frame, so a new level needs no new page. */
  live: React.RefObject<Live>;
  ceiling: number;
  mode: 'light' | 'dark';
  /** Changes with the theme, so the colors are read again. */
  themeKey: string;
  awake: boolean;
  /** Only while the owner has control: then the finger is the level. Null when it lifts. */
  onHand?: (level: number | null) => void;
  label: string;
  children?: React.ReactNode;
}

export function NightCanvas({ live, ceiling, mode, themeKey, awake, onHand, label, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const page = useRef<NightPage | null>(null);
  const finger = useRef<number | null>(null);
  const still = !!useReducedMotion();
  const [colors, setColors] = useState<ToyColors | null>(null);
  const latest = useRef({ ceiling, awake, still, colors });
  latest.current = { ceiling, awake, still, colors };

  // After App.tsx has put the theme's colors on the page.
  useEffect(() => {
    const soon = requestAnimationFrame(() => setColors(readColors(mode)));
    return () => cancelAnimationFrame(soon);
  }, [mode, themeKey]);

  useEffect(() => {
    if (!canvas.current || !box.current || !colors) return;
    const drawing = page.current ??= new NightPage(canvas.current);
    const fit = () => { if (box.current) drawing.size(box.current.clientWidth, box.current.clientHeight); };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box.current);
    let next = 0, drawn = 0, busy = true;
    const draw = (ms: number) => {
      next = requestAnimationFrame(draw);
      const now = latest.current;
      // Every frame while something moves, twelve a second while it only breathes, two for a still page.
      if (!now.colors || document.hidden || ms - drawn < (now.still ? 450 : busy ? 0 : 80)) return;
      drawn = ms;
      const { level, playing } = live.current;
      busy = drawing.frame(ms, { colors: now.colors, ceiling: now.ceiling, awake: now.awake, still: now.still, level, playing, finger: finger.current });
    };
    next = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(next); watch.disconnect(); };
  }, [colors, live]);

  const hand = (e: React.PointerEvent, level: number | null) => {
    if (!onHand) return;
    if (level !== null) e.preventDefault();
    const whole = (n: number | null) => (n === null ? null : Math.round(n));
    const same = whole(finger.current) === whole(level);
    finger.current = level;
    if (!same) onHand(whole(level));
  };
  const at = (e: React.PointerEvent) => page.current!.levelAt(e.clientY - e.currentTarget.getBoundingClientRect().top, ceiling);
  const lift = (e: React.PointerEvent) => { if (finger.current !== null) hand(e, null); };

  // Control went away under the finger.
  useEffect(() => { if (!onHand) finger.current = null; }, [onHand]);

  return (
    <div
      ref={box}
      className="relative h-[46dvh] max-h-[440px] min-h-[290px] select-none overflow-hidden rounded-[26px]"
      style={{ touchAction: onHand ? 'none' : 'pan-y', boxShadow: '0 18px 50px -24px rgba(0,0,0,0.7)' }}
      onPointerDown={(e) => { if (onHand && page.current) { e.currentTarget.setPointerCapture(e.pointerId); hand(e, at(e)); } }}
      onPointerMove={(e) => { if (finger.current !== null) hand(e, at(e)); }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onLostPointerCapture={lift}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" role="img" aria-label={label} />
      <div className="pointer-events-none absolute inset-0">{children}</div>
    </div>
  );
}
