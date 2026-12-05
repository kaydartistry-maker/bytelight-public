// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The game in a familiar's room. Each familiar keeps one of its own (the
// cards for those live in FamiliarOwnGames.tsx); tug-of-war and Crooked Dice
// are here. When it is a companion's move the house knocks on their door; the
// card just waits, and looks again every few seconds.
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Dices, Loader2 } from 'lucide-react';
import { apiFetch } from '../bytelight';
import { cn } from '../lib/utils';
import { OwnGameCard, type OwnGame } from './FamiliarOwnGames';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };
const ME = 'owner';

type Keeper = { id: string; name: string; emoji?: string; you: boolean };
type Tug = { players: [string, string]; position: number; turn: string; wins: Record<string, number>; line: string | null; winner: string | null };
type Dice = {
  status: 'open' | 'ready' | 'resolved' | 'called-off'; opener: string; side: 'over' | 'under'; against: string; stake: string;
  dice: [number, number] | null; total: number | null; winner: string | null; crooked: boolean; line: string | null;
  wins: Record<string, number>; pushes: number;
};
export type Games = { keepers: Keeper[]; tug: Tug | null; dice: Dice | null; line?: string; game: OwnGame | 'tug' | 'dice' | null; gameName: string | null; state: unknown };
export type Move = Record<string, unknown> & { game: string; kind: string };
export type { Keeper };

const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const TUG_GOAL = 5;

async function games(id: string, move?: Move): Promise<Games> {
  const response = await apiFetch(`/api/familiars/${encodeURIComponent(id)}/games`, move
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ move }) } : undefined);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || 'The game table did not answer.');
  return json as Games;
}

/** Whose move it is right now, if it is someone else's. */
function waitingOn(g: Games): string | null {
  if (g.game && g.game !== 'tug' && g.game !== 'dice') return null; // their own games wait on nobody but her
  const t = g.tug;
  if (t && !t.winner && t.turn !== ME) return t.turn;
  const d = g.dice;
  if (d?.status === 'open' && d.against !== ME) return d.against;
  return null;
}

export function KeeperGames({ familiarId, refName }: { familiarId: string; refName: string }) {
  const [g, setG] = useState<Games | null>(null);
  const [listenUntil, setListenUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => { try { setG(await games(familiarId)); } catch { /* the table stays as it was */ } }, [familiarId]);
  useEffect(() => { void load(); }, [load]);
  const waiting = g ? waitingOn(g) : null;
  const playingWithoutMe = !!g?.tug && !g.tug.winner && !g.tug.players.includes(ME);
  useEffect(() => {
    if (!waiting && !playingWithoutMe && listenUntil < Date.now()) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, 4000);
    return () => clearInterval(t);
  }, [waiting, playingWithoutMe, listenUntil, load]);

  const move = async (m: Move) => {
    setBusy(true); setError('');
    try {
      setG(await games(familiarId, m));
      // After asking a companion for something, keep looking for their answer a while.
      if (m.kind === 'ask') setListenUntil(Date.now() + 5 * 60_000);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'That move did not work.'); }
    finally { setBusy(false); }
  };

  if (!g) return null;
  const companions = g.keepers.filter((k) => !k.you);
  if (companions.length === 0) return null;
  const name = (id: string) => (id === ME ? 'You' : g.keepers.find((k) => k.id === id)?.name ?? id);

  if (!g.game) return null;
  return <section className="space-y-3">
    <h3 className="text-[11px] font-semibold uppercase tracking-widest text-white/60">{refName}'s game · {g.gameName}</h3>
    {g.game === 'tug' && <TugCard tug={g.tug} companions={companions} name={name} busy={busy} onMove={move} />}
    {g.game === 'dice' && <DiceCard dice={g.dice} companions={companions} name={name} busy={busy} onMove={move} />}
    {g.game !== 'tug' && g.game !== 'dice' && <OwnGameCard game={g.game} state={g.state} refName={refName} companions={companions} name={name} busy={busy} onMove={move} />}
    {error && <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}
  </section>;
}

const card: CSSProperties = { background: 'rgba(8,6,12,0.72)', borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` };
const pill = 'rounded-xl border px-3 py-1.5 text-xs font-semibold transition active:scale-95 disabled:opacity-50';
const chip = (on: boolean): CSSProperties => (on
  ? { background: GOLD, color: '#1a1206', borderColor: GOLD }
  : { borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, color: 'rgba(255,255,255,0.85)' });
const gold: CSSProperties = { background: GOLD, color: '#1a1206', borderColor: GOLD };

type CardProps = { companions: Keeper[]; name: (id: string) => string; busy: boolean; onMove: (m: Move) => Promise<void> };

function TugCard({ tug, companions, name, busy, onMove }: CardProps & { tug: Tug | null }) {
  const still = useReducedMotion();
  const [choosing, setChoosing] = useState(!tug);
  const [pair, setPair] = useState<string>(companions[0]?.id ?? '');
  useEffect(() => { if (!tug) setChoosing(true); }, [tug]);
  const options = [...companions.map((c) => ({ key: c.id, label: c.name })),
    ...(companions.length >= 2 ? [{ key: `${companions[0].id}|${companions[1].id}`, label: `${companions[0].name} vs ${companions[1].name}` }] : [])];
  const start = () => {
    const [a, b] = pair.split('|');
    void onMove(b ? { game: 'tug', kind: 'start', with: a, against: b } : { game: 'tug', kind: 'start', against: a }).then(() => setChoosing(false));
  };

  if (choosing || !tug) return <div className="space-y-3 rounded-2xl border p-4" style={card}>
    <div className="text-sm font-semibold" style={SERIF}>Tug-of-war</div>
    <div className="flex flex-wrap gap-2">{options.map((o) => <button key={o.key} type="button" className={pill} style={chip(pair === o.key)} onClick={() => setPair(o.key)}>
      {o.key.includes('|') ? o.label : `You vs ${o.label}`}</button>)}</div>
    <div className="flex gap-2">
      <button type="button" disabled={busy || !pair} className={cn(pill, 'flex-1 py-2')} style={gold} onClick={start}>Pick up the rope</button>
      {tug && <button type="button" className={pill} style={chip(false)} onClick={() => setChoosing(false)}>Back</button>}
    </div>
  </div>;

  const [left, right] = tug.players;
  const mine = tug.players.includes(ME);
  const myTurn = mine && (tug.turn === ME || !!tug.winner);
  const pct = ((tug.position + TUG_GOAL) / (TUG_GOAL * 2)) * 100;
  return <div className="space-y-3 rounded-2xl border p-4" style={card}>
    <div className="flex items-center justify-between">
      <div className="text-sm font-semibold" style={SERIF}>Tug-of-war</div>
      <button type="button" className="text-[11px] text-white/55 underline" onClick={() => setChoosing(true)}>New match</button>
    </div>
    <div className="flex items-center justify-between text-xs text-white/80">
      <span className={cn(tug.winner === left && 'font-bold')} style={{ color: tug.winner === left ? GOLD : undefined }}>{name(left)} · {tug.wins[left] ?? 0}</span>
      <span className={cn(tug.winner === right && 'font-bold')} style={{ color: tug.winner === right ? GOLD : undefined }}>{tug.wins[right] ?? 0} · {name(right)}</span>
    </div>
    <div className="relative h-8">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ background: 'repeating-linear-gradient(90deg, #b48a52 0 6px, #8a6538 6px 12px)' }} />
      <div className="absolute inset-y-0 left-0 w-0.5 bg-white/30" /><div className="absolute inset-y-0 right-0 w-0.5 bg-white/30" />
      <div className="absolute inset-y-0 left-1/2 w-px bg-white/15" />
      <motion.div className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{ background: '#e3463f', borderColor: GOLD }}
        animate={{ left: `${pct}%` }} transition={still ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 16 }} />
    </div>
    {tug.line && <p className="text-sm italic text-white/85" style={SERIF}>{tug.line}</p>}
    {myTurn
      ? <button type="button" disabled={busy} className={cn(pill, 'w-full py-2.5 text-sm')} style={gold} onClick={() => void onMove({ game: 'tug', kind: 'heave' })}>
        {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : tug.winner ? 'Another round' : 'Heave'}</button>
      : <p className="text-center text-xs text-white/55">{tug.winner ? `${name(tug.winner)} won that round.` : `Waiting on ${name(tug.turn)}…`}</p>}
  </div>;
}

function DiceCard({ dice, companions, name, busy, onMove }: CardProps & { dice: Dice | null }) {
  const [against, setAgainst] = useState(companions[0]?.id ?? '');
  const [side, setSide] = useState<'over' | 'under'>('over');
  const [stake, setStake] = useState('');
  const live = dice && (dice.status === 'open' || dice.status === 'ready');
  const mine = dice && (dice.opener === ME || dice.against === ME);
  const other = (s: 'over' | 'under') => (s === 'over' ? 'under' : 'over');

  return <div className="space-y-3 rounded-2xl border p-4" style={card}>
    <div className="flex items-center gap-2 text-sm font-semibold" style={SERIF}><Dices size={16} style={{ color: GOLD }} /> Crooked Dice</div>
    {dice && dice.status === 'resolved' && dice.dice && <div className="flex items-center gap-3">
      <span className="text-5xl leading-none text-white">{FACES[dice.dice[0] - 1]}{FACES[dice.dice[1] - 1]}</span>
      <div className="text-xs text-white/70">{[dice.opener, dice.against].map((p) => `${name(p)} ${dice.wins[p] ?? 0}`).join(' · ')}{dice.pushes ? ` · ${dice.pushes} push${dice.pushes === 1 ? '' : 'es'}` : ''}</div>
    </div>}
    {dice?.line && <p className="text-sm italic text-white/85" style={SERIF}>{dice.line}</p>}

    {live && dice.status === 'open' && dice.against === ME && <div className="flex gap-2">
      <button type="button" disabled={busy} className={cn(pill, 'flex-1 py-2')} style={gold} onClick={() => void onMove({ game: 'dice', kind: 'accept' })}>Take {other(dice.side)} seven</button>
      <button type="button" disabled={busy} className={pill} style={chip(false)} onClick={() => void onMove({ game: 'dice', kind: 'call-off' })}>Back out</button>
    </div>}
    {live && dice.status === 'open' && dice.opener === ME && <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-white/55">Waiting on {name(dice.against)} to take {other(dice.side)}…</p>
      <button type="button" disabled={busy} className={pill} style={chip(false)} onClick={() => void onMove({ game: 'dice', kind: 'call-off' })}>Call it off</button>
    </div>}
    {live && dice.status === 'ready' && mine && <button type="button" disabled={busy} className={cn(pill, 'w-full py-2.5 text-sm')} style={gold} onClick={() => void onMove({ game: 'dice', kind: 'roll' })}>
      {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : 'Roll'}</button>}
    {live && !mine && <p className="text-center text-xs text-white/55">{name(dice.opener)} and {name(dice.against)} are at the table.</p>}

    {!live && <div className="space-y-2">
      <div className="flex flex-wrap gap-2">{companions.map((c) => <button key={c.id} type="button" className={pill} style={chip(against === c.id)} onClick={() => setAgainst(c.id)}>vs {c.name}</button>)}</div>
      <div className="flex gap-2">{(['over', 'under'] as const).map((s) => <button key={s} type="button" className={cn(pill, 'flex-1')} style={chip(side === s)} onClick={() => setSide(s)}>{s === 'over' ? 'Over' : 'Under'} seven</button>)}</div>
      <input className="w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-sm text-white outline-none" maxLength={140} value={stake}
        onChange={(e) => setStake(e.target.value)} placeholder="The stake (loser makes coffee…)" />
      <button type="button" disabled={busy || !against} className={cn(pill, 'w-full py-2')} style={gold}
        onClick={() => void onMove({ game: 'dice', kind: 'open', side, against, stake }).then(() => setStake(''))}>Open the wager</button>
    </div>}
  </div>;
}
