// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// STOP on the owner's other screens, while a companion has control or the toy
// may be on. It goes to the house and from there to the phone, with no companion
// in between. The phone itself has Android's own pill, which needs no house;
// here that one is only told which colors to wear.
import React, { useEffect, useRef, useState } from 'react';
import { toyActive } from '@bytelight/shared';
import { Toys, toysMissing } from '../../bytelight/toys';
import { hex, mix, readColors } from './toy-look';
import { clock, elsewhereLine, NO_HOUSE } from './toy-words';
import { toysCall, useToys, useToysListening } from './useToys';

/** True when the press reached the house. */
export const pressStop = () => toysCall('/stop', 'POST').then(() => true, () => false);

export function ToyStop({ mode, themeKey }: { mode: 'light' | 'dark'; themeKey: string }) {
  return toysMissing() ? <StopFromHere /> : <Dress mode={mode} themeKey={themeKey} />;
}

function Dress({ mode, themeKey }: { mode: 'light' | 'dark'; themeKey: string }) {
  useEffect(() => {
    const soon = window.setTimeout(() => {
      const c = readColors(mode);
      // An app from before the pill has nothing to dress.
      void Toys.setLook({ surface: hex(mix(c.page, c.accent, 0.1)), ink: hex(c.ink), accent: hex(c.accent) }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(soon);
  }, [mode, themeKey]);
  return null;
}

const KEPT = 'bytelight.toy-stop-place';
const readPlace = (): { x: number; y: number } => {
  try {
    const p = JSON.parse(localStorage.getItem(KEPT) ?? '') as { x: unknown; y: unknown };
    if (typeof p.x === 'number' && typeof p.y === 'number' && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) return { x: p.x, y: p.y };
  } catch { /* never moved */ }
  return { x: 1, y: 0.12 };
};

function StopFromHere() {
  useToysListening();
  const { view } = useToys();
  const [lost, setLost] = useState(false);
  const [place, setPlace] = useState(readPlace);
  const [, turned] = useState(0);
  const pill = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    const again = () => turned((n) => n + 1);
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, []);
  if (!lost && !(view && toyActive(view))) return null;

  const line = lost ? NO_HOUSE : view ? elsewhereLine(view) : null;
  const press = async () => setLost(!(await pressStop()));
  const level = view?.running?.strength ?? 0;
  const time = view?.running?.msLeft ?? (view?.control ? view.control.msLeft : 0);
  const who = view?.running ? view.running.by ?? 'You' : view?.control?.name ?? 'Toy';
  const move = (e: React.PointerEvent) => {
    if (!from.current || !pill.current) return;
    const wide = window.innerWidth - pill.current.offsetWidth - 16, high = window.innerHeight - 74;
    const share = (at: number, free: number) => (free <= 0 ? 0 : Math.max(0, Math.min(1, (at - 8) / free)));
    setPlace({ x: share(from.current.left + e.clientX - from.current.x, wide), y: share(from.current.top + e.clientY - from.current.y, high) });
  };
  const drop = () => { if (from.current) { from.current = null; try { localStorage.setItem(KEPT, JSON.stringify(place)); } catch { /* it sits here until the page goes */ } } };

  return (
    <div
      ref={pill}
      className="fixed z-[9999] max-w-[18rem]"
      // A share of the free room: the pill's own width comes off by the same share.
      style={{ left: `calc(8px + (100vw - 16px) * ${place.x})`, top: `calc(8px + (100dvh - 74px) * ${place.y})`, transform: `translateX(${-100 * place.x}%)` }}
    >
      <div
        className="flex h-[58px] cursor-grab touch-none select-none items-center gap-2.5 rounded-full pl-4 pr-[5px] active:cursor-grabbing"
        style={{ background: 'color-mix(in srgb, var(--bytelight-page) 90%, var(--bytelight-accent))', color: 'var(--bytelight-text)', border: '1px solid color-mix(in srgb, var(--bytelight-accent) 45%, transparent)', boxShadow: '0 10px 30px -10px rgba(0,0,0,0.6)' }}
        onPointerDown={(e) => {
          const box = pill.current!.getBoundingClientRect();
          from.current = { x: e.clientX, y: e.clientY, left: box.left, top: box.top };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
      >
        <svg width="30" height="26" viewBox="0 0 30 26" aria-hidden>
          <path d={`M2 23 C11 23 13 ${23 - level} 26 ${23 - level}`} fill="none" stroke="var(--bytelight-accent)" strokeWidth="2" strokeLinecap="round" />
          <circle cx="26" cy={23 - level} r="3" fill="var(--bytelight-accent)" />
        </svg>
        <span className="min-w-0 pr-1 text-[13px] leading-tight">
          <span className="block max-w-32 truncate font-semibold">{who}</span>
          <span className="block whitespace-nowrap tabular-nums opacity-70">{time === null ? 'has control' : clock(time)}</span>
        </span>
        <button
          type="button" aria-label="Stop the toy and take control back"
          className="h-12 min-w-[76px] rounded-full px-4 text-[15px] font-bold tracking-wider text-white active:opacity-70" style={{ background: '#C62836' }}
          // It stops as the finger lands. A press here is never the start of a drag.
          onPointerDown={(e) => { e.stopPropagation(); void press(); }}
          onClick={(e) => { if (e.detail === 0) void press(); }}
        >
          STOP
        </button>
      </div>
      {line && (
        <div role="alert" className="mt-2 rounded-2xl px-3 py-2 text-xs" style={{ background: 'var(--bytelight-page)', color: 'var(--bytelight-text)', border: '1px solid var(--bytelight-border)' }}>
          {line}
          <button type="button" className="mt-1 block min-h-11 w-full text-xs font-semibold underline underline-offset-4" onClick={() => { setLost(false); void toysCall('/clear', 'POST').catch(() => {}); }}>
            It's off, hide this
          </button>
        </div>
      )}
    </div>
  );
}
