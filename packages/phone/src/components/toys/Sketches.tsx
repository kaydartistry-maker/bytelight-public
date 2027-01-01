// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The saved patterns, each with its own little curve. The house keeps them, so
// the owner and the companions see the same ones.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, MoreHorizontal, Repeat } from 'lucide-react';
import { playCurve, playLap, playTop, type ToyPartName, type ToyPattern, type ToyPerson, type ToyPhase } from '@bytelight/shared';
import { cn } from '../../lib/utils';
import type { placesStyles } from '../portals/places-ui';
import { clock, partName } from './toy-words';
import { toysCall } from './useToys';

type Styles = ReturnType<typeof placesStyles>;

export async function readSketches(): Promise<ToyPattern[]> {
  return (await toysCall<{ patterns?: ToyPattern[]; view?: undefined }>('/patterns')).patterns ?? [];
}
export const keepSketch = (name: string, phases: ToyPhase[], repeat: number, part?: ToyPartName) => toysCall<{ view?: undefined }>('/patterns', 'POST', { name, phases, repeat, part });

export function Curve({ phases, repeat, accent, on }: { phases: ToyPhase[]; repeat: number; accent: string; on?: boolean }) {
  // As high as the card whatever its top is: this is about its shape.
  const line = useMemo(() => {
    const play = { phases, repeat, title: null }, top = Math.max(1, playTop(play)) / 20;
    return playCurve(play, 90).map((y, i) => `${i ? 'L' : 'M'}${(2 + (i / 89) * 116).toFixed(1)} ${(41 - (y / top) * 36).toFixed(1)}`).join(' ');
  }, [phases, repeat]);
  return (
    <svg viewBox="0 0 120 44" className="h-14 w-full" preserveAspectRatio="none" aria-hidden>
      <path d={`${line} L118 43 L2 43 Z`} fill={accent} opacity={on ? 0.24 : 0.12} />
      <path d="M0 43.5 H120" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <path d={line} fill="none" stroke={accent} strokeWidth={on ? 2.6 : 1.9} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Sketches({ s, sketches, people, playing, canPlay, onPlay, onChanged, onError }: {
  s: Styles; sketches: ToyPattern[]; people: ToyPerson[]; playing: string | null; canPlay: boolean;
  onPlay: (sketch: ToyPattern) => void; onChanged: () => void; onError: (line: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const chosen = sketches.find((p) => p.id === open) ?? null;
  const madeBy = (p: ToyPattern) => (p.madeBy === null ? 'Yours' : people.find((c) => c.id === p.madeBy)?.name ?? 'Someone who left');
  return (
    <section aria-label="Saved patterns" className="mt-7">
      <h2 className={cn('px-1 text-lg', s.colors.textMain)} style={{ fontFamily: 'var(--font-heading, inherit)' }}>Sketches</h2>
      {!sketches.length && <p className={cn(s.muted, 'px-1 pt-1')}>Nothing kept yet. When you like what's playing, or what your own finger drew, keep it here by name.</p>}
      <div className="mt-3 grid grid-cols-2 gap-3">
        {sketches.map((p) => {
          const on = playing !== null && playing === p.name;
          return (
            <div key={p.id} className={cn('relative overflow-hidden rounded-2xl', s.colors.textMain)} style={{ background: 'color-mix(in srgb, var(--bytelight-page) 88%, var(--bytelight-accent))', outline: on ? `1.5px solid ${s.colors.accent}` : undefined }}>
              <button type="button" disabled={!canPlay} onClick={() => onPlay(p)} aria-label={`Play ${p.name}`} className="block w-full px-3 pb-3 pt-3 text-left transition-transform active:scale-[0.98] disabled:opacity-60">
                <Curve phases={p.phases} repeat={p.repeat} accent={s.colors.accent} on={on} />
                <span className="mt-2 block truncate pr-7 text-[15px] font-semibold">{p.name}</span>
                <span className={cn(s.muted, 'mt-0.5 flex items-center gap-1.5 tabular-nums')}>{madeBy(p)}, {clock(playLap({ ...p, title: p.name }) * Math.max(1, p.repeat) * 1000)}{p.part && `, ${partName(p.part).toLowerCase()}`}{p.repeat === 0 && <Repeat size={11} aria-label="goes round until you stop it" />}</span>
              </button>
              <button type="button" aria-label={`Rename or remove ${p.name}`} onClick={() => setOpen(open === p.id ? null : p.id)} className={cn('absolute bottom-6 right-0 flex h-11 w-11 items-center justify-center', s.colors.textMuted)}>
                <MoreHorizontal size={18} />
              </button>
            </div>
          );
        })}
      </div>
      {chosen && <Change key={chosen.id} s={s} sketch={chosen} onDone={() => { setOpen(null); onChanged(); }} onClose={() => setOpen(null)} onError={onError} />}
    </section>
  );
}

function Change({ s, sketch, onDone, onClose, onError }: { s: Styles; sketch: ToyPattern; onDone: () => void; onClose: () => void; onError: (line: string) => void }) {
  const [name, setName] = useState(sketch.name);
  const [sure, setSure] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);
  const go = async (work: () => Promise<unknown>) => { try { await work(); onDone(); } catch (err) { onError(err instanceof Error ? err.message : 'That did not work.'); } };
  return (
    <div ref={box} className={cn(s.panel, 'mt-3')}>
      <label className={s.muted}>Name<input className={cn(s.field, 'mt-1')} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!name.trim() || name.trim() === sketch.name} className={cn(s.primary, 'min-h-11 disabled:opacity-50')} style={s.primaryStyle} onClick={() => void go(() => toysCall(`/patterns/${sketch.id}`, 'PATCH', { name }))}>Rename</button>
        <button type="button" className={cn(s.button, 'min-h-11')} onClick={() => (sure ? void go(() => toysCall(`/patterns/${sketch.id}`, 'DELETE')) : setSure(true))}>{sure ? 'Yes, remove it' : 'Remove'}</button>
        <button type="button" className={cn(s.button, 'min-h-11')} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/** One line: name it and it is kept. */
export function KeepIt({ s, what, phases, repeat, part, onKept, onError }: { s: Styles; what: string; phases: ToyPhase[]; repeat: number; part?: ToyPartName; onKept: () => void; onError: (line: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  if (!open) {
    return (
      <button type="button" className={cn('mt-3 flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium', s.colors.textMain)} onClick={() => setOpen(true)}>
        <Bookmark size={15} style={{ color: s.colors.accent }} /> {what}
      </button>
    );
  }
  const keep = async () => { try { await keepSketch(name, phases, repeat, part); setOpen(false); setName(''); onKept(); } catch (err) { onError(err instanceof Error ? err.message : 'That did not work.'); } };
  return (
    <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void keep(); }}>
      <input autoFocus aria-label="Name" placeholder="Give it a name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className={cn(s.field, 'min-h-11')} />
      <button type="submit" disabled={!name.trim()} className={cn(s.primary, 'min-h-11 disabled:opacity-50')} style={s.primaryStyle}>Keep</button>
    </form>
  );
}
