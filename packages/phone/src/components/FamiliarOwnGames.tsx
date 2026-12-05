// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Each familiar's own game, as a card in its room. The house keeps the rules
// and the secrets (the queen, the lie, the charger, the moment the music
// stops); these cards only show what is safe to show, and send her moves.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Flame, Hand, Loader2, Music, Sparkles, Wind } from 'lucide-react';
import { cn } from '../lib/utils';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };
const card: CSSProperties = { background: 'rgba(8,6,12,0.72)', borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` };
const pill = 'rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 disabled:opacity-50';
const chip = (on: boolean): CSSProperties => (on ? { background: GOLD, color: '#1a1206', borderColor: GOLD } : { borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, color: 'rgba(255,255,255,0.85)' });
const gold: CSSProperties = { background: GOLD, color: '#1a1206', borderColor: GOLD };

export type OwnGame = 'lady' | 'memory' | 'which-hand' | 'truths' | 'charger' | 'chair' | 'glitter' | 'ember';
type Keeper = { id: string; name: string };
type Props = { refName: string; companions: Keeper[]; name: (id: string) => string; busy: boolean; onMove: (m: { game: string; kind: string } & Record<string, unknown>) => Promise<void> };

export function OwnGameCard({ game, state, ...props }: Props & { game: OwnGame; state: unknown }) {
  const s = state as Record<string, unknown> | null;
  const body = (() => {
    switch (game) {
      case 'lady': return <Lady s={s as never} {...props} />;
      case 'memory': return <Memory s={s as never} {...props} />;
      case 'which-hand': return <WhichHand s={s as never} {...props} />;
      case 'truths': return <Truths s={s as never} {...props} />;
      case 'charger': return <Charger s={s as never} {...props} />;
      case 'chair': return <Chair s={s as never} {...props} />;
      case 'glitter': return <Glitter s={s as never} {...props} />;
      case 'ember': return <Ember s={s as never} {...props} />;
    }
  })();
  return <div className="space-y-3 rounded-2xl border p-4 text-white" style={card}>
    {body}
    {typeof s?.line === 'string' && s.line && <p className="text-sm italic text-white/85" style={SERIF}>{s.line}</p>}
  </div>;
}

const Big = ({ children, onClick, busy, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) =>
  <button type="button" disabled={busy || disabled} className={cn(pill, 'w-full py-2.5 text-sm')} style={gold} onClick={onClick}>
    {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : children}</button>;
const Score = ({ children }: { children: ReactNode }) => <div className="text-[11px] uppercase tracking-widest text-white/55">{children}</div>;

// ---------------------------------------------------------------------------

type LadyS = { status: 'dealt' | 'shown'; queen: number | null; flashed: number | null; pick: number | null; palmed: boolean; wins: number; losses: number } | null;
function Lady({ s, busy, onMove }: Props & { s: LadyS }) {
  const still = useReducedMotion();
  const dealt = s?.status === 'dealt';
  return <>
    <Score>You {s?.wins ?? 0} · Dealer {s?.losses ?? 0}</Score>
    <div className="flex justify-center gap-3 py-2">{[0, 1, 2].map((i) => {
      const face = s?.status === 'shown';
      const isQueen = face && s.queen === i;
      return <motion.button key={`${i}-${s?.status}-${s?.wins}-${s?.losses}`} type="button" disabled={!dealt || busy}
        onClick={() => void onMove({ game: 'lady', kind: 'pick', card: i })}
        initial={still || face ? false : { y: -30, rotate: (i - 1) * 20, opacity: 0 }} animate={{ y: 0, rotate: (i - 1) * 4, opacity: 1 }} transition={{ delay: i * 0.08 }}
        className="relative flex h-28 w-20 items-center justify-center rounded-xl border-2 text-3xl shadow-lg"
        style={face
          ? { background: '#f8f1e3', color: isQueen ? '#c0262d' : '#1b1b1b', borderColor: s.pick === i ? GOLD : '#d8ccb4' }
          : { background: 'repeating-linear-gradient(45deg, #3a1d4f 0 6px, #2a1438 6px 12px)', borderColor: GOLD }}>
        {face ? (isQueen ? 'Q♥' : '♠') : ''}
        {dealt && s.flashed === i && <span className="absolute right-1 top-1 h-3 w-3 rounded-sm" style={{ background: '#c0262d' }} />}
      </motion.button>;
    })}</div>
    {!dealt && <Big busy={busy} onClick={() => void onMove({ game: 'lady', kind: 'deal' })}>{s ? 'Deal again' : 'Deal'}</Big>}
    {dealt && <p className="text-center text-xs text-white/55">Tap the queen.</p>}
  </>;
}

// ---------------------------------------------------------------------------

const PADS = ['#f2b53b', '#ff8f6b', '#e65fa8', '#9a7bff'];
type MemoryS = { status: 'showing' | 'over'; sequence: number[]; best: number } | null;
function Memory({ s, busy, onMove }: Props & { s: MemoryS }) {
  const [lit, setLit] = useState<number | null>(null);
  const [taps, setTaps] = useState<number[]>([]);
  const [watching, setWatching] = useState(false);
  const key = s ? `${s.status}:${s.sequence.join('')}` : '';
  useEffect(() => {
    setTaps([]);
    if (!s || s.status !== 'showing') return;
    setWatching(true);
    let i = 0;
    const tick = () => {
      if (i >= s.sequence.length * 2) { setLit(null); setWatching(false); return; }
      setLit(i % 2 === 0 ? s.sequence[i / 2] : null);
      i++;
      timer = window.setTimeout(tick, i % 2 === 0 ? 220 : 520);
    };
    let timer = window.setTimeout(tick, 500);
    return () => window.clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tap = (pad: number) => {
    if (!s || s.status !== 'showing' || watching) return;
    const next = [...taps, pad];
    setTaps(next);
    setLit(pad); window.setTimeout(() => setLit(null), 180);
    if (next.length === s.sequence.length) void onMove({ game: 'memory', kind: 'answer', taps: next });
  };
  return <>
    <Score>Best {s?.best ?? 0} in a row{s?.status === 'showing' ? ` · this one: ${s.sequence.length}` : ''}</Score>
    <div className="mx-auto grid w-48 grid-cols-2 gap-3 py-2">{PADS.map((c, i) => <button key={i} type="button" aria-label={`arm ${i + 1}`} onClick={() => tap(i)}
      className="h-20 rounded-2xl border-2 transition" style={{ borderColor: c, background: lit === i ? c : `color-mix(in srgb, ${c} 18%, transparent)`, boxShadow: lit === i ? `0 0 28px ${c}` : 'none' }} />)}</div>
    {s?.status === 'showing'
      ? <p className="text-center text-xs text-white/55">{watching ? 'Watch…' : `Your turn: ${taps.length} of ${s.sequence.length}`}</p>
      : <Big busy={busy} onClick={() => void onMove({ game: 'memory', kind: 'start' })}>{s ? 'Again' : 'Start'}</Big>}
  </>;
}

// ---------------------------------------------------------------------------

type HandS = { hand: string | null; guess: string | null; youWin: number; theyWin: number } | null;
function WhichHand({ s, refName, busy, onMove }: Props & { s: HandS }) {
  return <>
    <Score>You {s?.youWin ?? 0} · {refName} {s?.theyWin ?? 0}</Score>
    <p className="text-xs text-white/60">Hide the treat in one hand. {refName} picks.</p>
    <div className="grid grid-cols-2 gap-3">{(['left', 'right'] as const).map((h) => <button key={h} type="button" disabled={busy}
      onClick={() => void onMove({ game: 'which-hand', kind: 'hide', hand: h })}
      className={cn(pill, 'flex flex-col items-center gap-1 py-4 text-sm')} style={chip(s?.hand === h)}>
      <Hand size={26} className={h === 'left' ? '-scale-x-100' : ''} /> {h === 'left' ? 'Left hand' : 'Right hand'}</button>)}</div>
  </>;
}

// ---------------------------------------------------------------------------

type TruthsS = { status: 'told' | 'revealed'; teller: string; statements: string[]; lie: number | null; yourGuess: number | null; theirGuess: number | null; fooled: Record<string, number>; caught: Record<string, number> } | null;
function Truths({ s, refName, companions, name, busy, onMove }: Props & { s: TruthsS }) {
  const [lines, setLines] = useState(['', '', '']);
  const [lie, setLie] = useState(0);
  const theirs = s?.status === 'told' && s.teller !== 'owner';
  const fooledYou = s?.fooled?.owner ?? 0;
  return <>
    <Score>{refName} caught {Object.values(s?.caught ?? {}).reduce((a, b) => a + b, 0)} · fooled {Object.values(s?.fooled ?? {}).reduce((a, b) => a + b, 0)}{fooledYou ? ` (you fooled ${refName} ${fooledYou}×)` : ''}</Score>
    {s && (theirs || s.status === 'revealed') && <ol className="space-y-2">{s.statements.map((t, i) => {
      const isLie = s.status === 'revealed' && s.lie === i;
      return <li key={i}><button type="button" disabled={!theirs || busy} onClick={() => void onMove({ game: 'truths', kind: 'guess', guess: i })}
        className="w-full rounded-xl border px-3 py-2 text-left text-sm" style={{ ...SERIF, borderColor: isLie ? '#e3463f' : `color-mix(in srgb, ${GOLD} 30%, transparent)`, background: isLie ? 'rgba(227,70,63,0.14)' : 'rgba(0,0,0,0.25)' }}>
        <span className="mr-2 text-white/50">{i + 1}.</span>{t}
        {s.status === 'revealed' && <span className="ml-2 text-[11px] text-white/55">{isLie ? '· the lie' : ''}{s.theirGuess === i ? ` · ${refName}'s pick` : ''}{s.yourGuess === i ? ' · your pick' : ''}</span>}
      </button></li>;
    })}</ol>}
    {theirs && <p className="text-center text-xs text-white/60">{name(s.teller)} told these. Tap the one you think is the lie.</p>}
    {!theirs && <div className="space-y-2 border-t pt-3" style={{ borderColor: `color-mix(in srgb, ${GOLD} 20%, transparent)` }}>
      <p className="text-xs text-white/60">Your turn to lie to {refName}. Two true, one not. Tap the dot by the lie.</p>
      {lines.map((v, i) => <div key={i} className="flex items-center gap-2">
        <button type="button" aria-label={`number ${i + 1} is the lie`} onClick={() => setLie(i)} className="h-5 w-5 shrink-0 rounded-full border-2" style={{ borderColor: GOLD, background: lie === i ? GOLD : 'transparent' }} />
        <input className="min-w-0 flex-1 rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-sm text-white outline-none" maxLength={200} value={v}
          onChange={(e) => setLines((l) => l.map((x, j) => (j === i ? e.target.value : x)))} placeholder={['I once…', 'I have never…', 'My favorite…'][i]} />
      </div>)}
      <Big busy={busy} disabled={lines.some((l) => !l.trim())} onClick={() => void onMove({ game: 'truths', kind: 'tell', statements: lines, lie }).then(() => setLines(['', '', '']))}>Tell {refName}</Big>
      <div className="flex flex-wrap gap-2">{companions.map((c) => <button key={c.id} type="button" disabled={busy} className={pill} style={chip(false)}
        onClick={() => void onMove({ game: 'truths', kind: 'ask', who: c.id })}>Make {c.name} play</button>)}</div>
    </div>}
  </>;
}

// ---------------------------------------------------------------------------

const SPOTS = ['under the couch', 'in the cashmere', 'behind the fridge', 'inside a boot', 'in the plant pot', 'in a coat pocket', 'in the bathtub', 'under a pillow', 'on top of the bookcase'];
const SPOT_ICONS = ['🛋️', '🧣', '🧊', '👢', '🪴', '🧥', '🛁', '🛏️', '📚'];
type ChargerS = { status: 'hidden' | 'found' | 'lost'; spot: number | null; guesses: Array<{ spot: number; hint: string }>; battery: number; wins: number; losses: number } | null;
function Charger({ s, refName, busy, onMove }: Props & { s: ChargerS }) {
  const hidden = s?.status === 'hidden';
  const batt = hidden ? s.battery : s?.status === 'lost' ? s.battery : 100;
  return <>
    <div className="flex items-center justify-between"><Score>Found {s?.wins ?? 0} · lost {s?.losses ?? 0}</Score>
      <span className="rounded-md border px-2 py-0.5 text-xs" style={{ borderColor: batt <= 8 ? '#e3463f' : 'rgba(255,255,255,0.3)', color: batt <= 8 ? '#ff7a72' : 'rgba(255,255,255,0.75)' }}>🔋 {batt}%</span></div>
    <div className="grid grid-cols-3 gap-2">{SPOTS.map((label, i) => {
      const g = s?.guesses.find((x) => x.spot === i);
      const here = s && s.status !== 'hidden' && s.spot === i;
      return <button key={i} type="button" disabled={!hidden || busy || !!g} onClick={() => void onMove({ game: 'charger', kind: 'guess', spot: i })}
        className="flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2 text-[10px] leading-tight text-white/80"
        style={{ borderColor: here ? GOLD : g ? (g.hint === 'warmer' ? '#ff9a5a' : '#6aa6ff') : 'rgba(255,255,255,0.15)', background: here ? 'rgba(217,180,108,0.2)' : 'rgba(0,0,0,0.25)' }}>
        <span className="text-xl">{here ? '🔌' : SPOT_ICONS[i]}</span>{label}{g && <span style={{ color: g.hint === 'warmer' ? '#ff9a5a' : '#6aa6ff' }}>{g.hint}</span>}
      </button>;
    })}</div>
    {hidden ? <p className="text-center text-xs text-white/55">{3 - s.guesses.length} guess{3 - s.guesses.length === 1 ? '' : 'es'} left.</p>
      : <Big busy={busy} onClick={() => void onMove({ game: 'charger', kind: 'hide' })}>{s ? `Let ${refName} hide it again` : 'Plug your phone in (go on)'}</Big>}
  </>;
}

// ---------------------------------------------------------------------------

type ChairS = { status: 'playing' | 'sat'; places: Array<{ who: string; seconds: number | null }> | null; yourGoodChairs: number; rounds: number } | null;
function Chair({ s, refName, name, busy, onMove }: Props & { s: ChairS }) {
  const still = useReducedMotion();
  const playing = s?.status === 'playing';
  return <>
    <Score>The good chair: you {s?.yourGoodChairs ?? 0} · {refName} {(s?.rounds ?? 0) - (s?.yourGoodChairs ?? 0)}</Score>
    {playing && <div className="flex justify-center gap-3 py-3 text-2xl" style={{ color: GOLD }}>{[0, 1, 2].map((i) =>
      <motion.span key={i} animate={still ? undefined : { y: [0, -10, 0] }} transition={{ repeat: Infinity, duration: 0.6, delay: i * 0.15 }}><Music size={22} /></motion.span>)}</div>}
    {s?.status === 'sat' && s.places && <ol className="space-y-1 text-sm">{s.places.map((pl, i) => <li key={pl.who} className="flex justify-between rounded-lg bg-black/25 px-3 py-1.5">
      <span>{i === 0 ? '👑 ' : ''}{pl.who === 'familiar' ? refName : name(pl.who)}{i === 0 ? ' · the good chair' : ''}</span>
      <span className="text-white/50">{pl.seconds !== null ? `${pl.seconds.toFixed(2)}s` : ''}</span></li>)}</ol>}
    {playing
      ? <Big busy={busy} onClick={() => void onMove({ game: 'chair', kind: 'sit' })}>SIT!</Big>
      : <div className="flex gap-2">
        <div className="flex-1"><Big busy={busy} onClick={() => void onMove({ game: 'chair', kind: 'start' })}>{s ? 'Again' : 'Start the music'}</Big></div>
        {s?.status === 'sat' && <button type="button" disabled={busy} className={pill} style={chip(false)} onClick={() => void onMove({ game: 'chair', kind: 'complain' })}>Complain</button>}
      </div>}
    {playing && <p className="text-center text-[11px] text-white/50">Sit the moment the music stops. Not before.</p>}
  </>;
}

// ---------------------------------------------------------------------------

type GlitterS = { last: number; total: number; best: number } | null;
const SPARKS = 14;
function Glitter({ s, refName, busy, onMove }: Props & { s: GlitterS }) {
  const still = useReducedMotion();
  const [round, setRound] = useState(0);
  const [caught, setCaught] = useState<Set<number>>(new Set());
  const [falling, setFalling] = useState(false);
  const sparks = useRef<Array<{ x: number; delay: number; dur: number }>>([]);
  const start = () => {
    sparks.current = Array.from({ length: SPARKS }, () => ({ x: 6 + Math.random() * 88, delay: Math.random() * 3.2, dur: (still ? 4.5 : 2.6) + Math.random() * 1.6 }));
    setCaught(new Set()); setFalling(true); setRound((r) => r + 1);
  };
  useEffect(() => {
    if (!falling) return;
    const longest = Math.max(...sparks.current.map((x) => x.delay + x.dur)) * 1000 + 200;
    const t = window.setTimeout(() => { setFalling(false); }, longest);
    return () => window.clearTimeout(t);
  }, [falling, round]);
  const sent = useRef(0);
  useEffect(() => {
    if (falling || round === 0 || sent.current === round) return;
    sent.current = round;
    void onMove({ game: 'glitter', kind: 'score', caught: caught.size, total: SPARKS });
  }, [falling, round, caught, onMove]);
  return <>
    <Score>Best {s?.best ?? 0} of {SPARKS}{s ? ` · last ${s.last}` : ''}</Score>
    <div className="relative h-56 overflow-hidden rounded-xl" style={{ background: 'radial-gradient(80% 60% at 50% 0%, #3c2a5a, #0d0a16)' }}>
      {!falling && <div className="absolute inset-0 flex items-center justify-center text-sm italic text-white/60" style={SERIF}>{refName} is holding in a sneeze.</div>}
      <AnimatePresence>{falling && sparks.current.map((sp, i) => !caught.has(i) && <motion.button key={`${round}-${i}`} type="button" aria-label="catch"
        onPointerDown={() => setCaught((c) => new Set(c).add(i))}
        className="absolute -top-6 flex h-10 w-10 -translate-x-1/2 items-center justify-center" style={{ left: `${sp.x}%` }}
        initial={{ y: 0, opacity: 1 }} animate={{ y: 260, rotate: 180 }} exit={{ scale: 2, opacity: 0 }} transition={{ delay: sp.delay, duration: sp.dur, ease: 'linear' }}>
        <Sparkles size={22} style={{ color: i % 2 ? '#ffd9f2' : GOLD, filter: `drop-shadow(0 0 6px ${GOLD})` }} />
      </motion.button>)}</AnimatePresence>
      {falling && <div className="absolute right-2 top-2 text-xs text-white/70">{caught.size} caught</div>}
    </div>
    {!falling && <Big busy={busy} onClick={start}>{s ? 'Bless you. Again?' : `Make ${refName} sneeze`}</Big>}
  </>;
}

// ---------------------------------------------------------------------------

type EmberS = { heat: number; streak: number; best: number } | null;
function Ember({ s, refName, companions, busy, onMove }: Props & { s: EmberS }) {
  const still = useReducedMotion();
  const heat = s?.heat ?? 0;
  const glow = Math.max(0.15, Math.min(1, heat / 9));
  return <>
    <Score>{s ? `${s.streak} turns alive · best ${s.best}` : 'Best 0'}</Score>
    <div className="flex flex-col items-center py-2">
      <motion.div className="flex h-24 w-24 items-center justify-center rounded-full" animate={still || !s ? undefined : { scale: [1, 1.06, 1] }} transition={{ repeat: Infinity, duration: 1.4 }}
        style={{ background: `radial-gradient(circle, rgba(255,240,200,${glow}) 0%, rgba(255,120,40,${glow}) 35%, rgba(140,40,160,${glow * 0.6}) 65%, transparent 72%)` }}>
        <Flame size={30} style={{ color: heat > 8 ? '#fff' : '#ffd08a', opacity: s ? 1 : 0.4 }} /></motion.div>
      {s && <div className="mt-2 flex w-40 items-center gap-1">{Array.from({ length: 10 }, (_, i) => <span key={i} className="h-1.5 flex-1 rounded-full"
        style={{ background: i < heat ? (heat >= 2 && heat <= 8 ? GOLD : '#e3463f') : i === 1 || i === 7 ? 'rgba(217,180,108,0.35)' : 'rgba(255,255,255,0.12)' }} />)}</div>}
      {s && <p className="mt-1 text-[11px] text-white/50">Keep it between the marks: not too cold, not too wild.</p>}
    </div>
    {s ? <div className="space-y-2">
      <Big busy={busy} onClick={() => void onMove({ game: 'ember', kind: 'tend', how: 'breathe' })}><Wind size={14} className="mr-1 inline" /> Breathe on it</Big>
      <div className="flex flex-wrap gap-2">{[...companions, { id: 'familiar', name: refName }].map((c) => <button key={c.id} type="button" disabled={busy} className={pill} style={chip(false)}
        onClick={() => void onMove({ game: 'ember', kind: 'tend', how: 'pass', to: c.id })}>Pass to {c.name}</button>)}</div>
    </div> : <Big busy={busy} onClick={() => void onMove({ game: 'ember', kind: 'start' })}>Hold out your hands</Big>}
  </>;
}
