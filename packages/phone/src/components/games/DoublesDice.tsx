// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Doubles & Dice, in the Games room (backend: routes/doubles.ts). Pick who
// you're doubling with, do your real task on the timer, roll the d20 for a
// reward that lands in real life. Each game has its own room, and every move
// and every answer of ours shows up right here on this screen, in the same rail
// the Fleet Room uses, so there is no going back to the chat to find it. Three
// rounds a game. The bag keeps tokens and keepsakes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, Check, Dices, Loader2, Maximize2, MessageCircle, Minimize2, Pause, Play } from 'lucide-react';
import { apiFetch, markRead } from '../../bytelight';
import { getOwnSendIcon } from '../../lib/sendIcons';
import { RailConversation, type RailMessage } from './GameRail';
import { cn } from '../../lib/utils';
import { playDiceRoll, previewClick } from '../../lib/house-sounds';
import { buzz } from '../../lib/buzz';
import { askForTimerAlarm, clearTimerAlarm, setTimerAlarm } from '../../lib/timer-alarm';
import { tumblePlan } from '../../lib/d20';
import { DiceRoll } from './DiceRoll';
import type { ThemeColors } from '../../lib/theme';
import { useHouseRoster, type HouseCompanion } from '../../lib/house';

/** A companion's slug from the roster, 'all', or 'human'. */
type Partner = string;
interface Round {
  id: string; round: number; yourTask: string; friendTask: string | null; minutes: number; startedAt: string;
  status: 'working' | 'rolled'; faces: number[]; rewards: Array<{ face: number; name: string }>;
  hunt: Array<{ item: string; found: boolean }> | null;
}
interface Session { id: string; partner: Partner; friend: string | null; status: 'active' | 'done' | 'abandoned'; rounds: Round[] }
interface BagItem { id: string; kind: 'token' | 'loot'; name: string; inscription: string | null; usedAt: string | null }
/** The game's own room; null for an older game that talked in the chat. */
interface Room { threadId: string; conversation: RailMessage[]; pending: boolean }
interface State {
  session: Session | null; last: Session | null; bag: BagItem[]; table: Record<string, string>; rounds: number;
  /** The table as it ships, the faces the owner writes, and how long each may be. */
  blanks?: Record<string, string>; editable?: number[]; faceMax?: number;
  room?: Room | null;
}

const FALLBACK_EDITABLE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13];

function partnersFor(companions: HouseCompanion[]): Array<[Partner, string]> {
  const one = companions.map((c): [Partner, string] => [c.slug, c.display_name || c.slug]);
  return companions.length > 1 ? [...one, ['all', 'All of us'], ['human', 'A human friend']] : [...one, ['human', 'A human friend']];
}
const partnerNameFor = (companions: HouseCompanion[]) => (s: Session) => {
  if (s.partner === 'human') return s.friend || 'your friend';
  if (s.partner === 'all') return companions.map((c) => c.display_name || c.slug).join(' & ') || 'all of us';
  const c = companions.find((x) => x.slug === s.partner);
  return c?.display_name || s.partner;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as T;
}
const post = <T,>(url: string, body?: unknown) => call<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** The round's timer, kept on this phone so a pause survives closing the app. It
 *  buzzes at 0:00 while she's on this screen; while she's away (app hidden, or
 *  another screen) a phone notification buzzes for it (lib/timer-alarm.ts). */
function useRoundTimer(round: Round | null) {
  const key = round ? `bytelight.doubles-timer.${round.id}` : '';
  const read = () => { try { return JSON.parse(localStorage.getItem(key) || '{}') as { pausedAt?: number; pausedMs?: number; early?: boolean }; } catch { return {}; } };
  const [saved, setSaved] = useState(read);
  const [now, setNow] = useState(Date.now());
  const rang = useRef(false);
  useEffect(() => { setSaved(read()); rang.current = false; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const store = (next: typeof saved) => { setSaved(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ } };
  const running = Boolean(round && round.status === 'working' && !saved.early && !saved.pausedAt);
  const endsAt = round ? Date.parse(round.startedAt) + round.minutes * 60_000 + (saved.pausedMs ?? 0) : 0;
  const alarm = useRef({ id: '', running: false, endsAt: 0, round: 0 });
  alarm.current = { id: round?.id ?? '', running, endsAt, round: round?.round ?? 0 };
  useEffect(() => {
    const id = round?.id;
    if (!id) return;
    const n = round.round;
    if (running && endsAt > Date.now()) askForTimerAlarm();
    const sync = () => {
      if (running && document.visibilityState === 'hidden') setTimerAlarm(id, endsAt, n); else clearTimerAlarm(id);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => { document.removeEventListener('visibilitychange', sync); clearTimerAlarm(id); };
  }, [round?.id, running, endsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the dice screen with the clock still running: the alarm keeps watch.
  // (Declared after the effect above, so its cleanup runs second and wins.)
  useEffect(() => () => {
    const a = alarm.current;
    if (a.id && a.running) setTimerAlarm(a.id, a.endsAt, a.round);
  }, []);
  if (!round) return null;
  const total = round.minutes * 60_000;
  const pausedSoFar = (saved.pausedMs ?? 0) + (saved.pausedAt ? now - saved.pausedAt : 0);
  const left = Math.max(0, total - (now - Date.parse(round.startedAt) - pausedSoFar));
  const done = left === 0 || Boolean(saved.early);
  if (left === 0 && !rang.current && round.status === 'working') {
    rang.current = true;
    buzz('timer');
    previewClick('chime');
  }
  return {
    left, done, early: Boolean(saved.early), paused: Boolean(saved.pausedAt),
    pause: () => store({ ...saved, pausedAt: Date.now() }),
    resume: () => store({ ...saved, pausedAt: undefined, pausedMs: (saved.pausedMs ?? 0) + (saved.pausedAt ? Date.now() - saved.pausedAt : 0) }),
    endEarly: () => store({ ...saved, early: true }),
  };
}

const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function DoublesDice({ colors, accent, accentText, onExit }: { colors: ThemeColors; accent: string; /** Text that reads on the accent. */ accentText: string; onExit: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { companions } = useHouseRoster();
  const PARTNERS = partnersFor(companions);
  const partnerName = partnerNameFor(companions);
  const [partner, setPartner] = useState<Partner>('all');
  // One companion in the house: there is no 'all', so start on them.
  useEffect(() => { if (companions.length === 1 && partner === 'all') setPartner(companions[0].slug); }, [companions, partner]);
  const [friend, setFriend] = useState('');
  const [task, setTask] = useState('');
  const [friendTask, setFriendTask] = useState('');
  const [minutes, setMinutes] = useState(25);
  const [cashing, setCashing] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const huntInput = useRef<HTMLInputElement>(null);
  const [huntIndex, setHuntIndex] = useState<number | null>(null);

  // NO SPOILERS: from the tap until the last die settles, everything the server
  // sends back (the result card, the bag, the roll's line and our replies in
  // the room, the next round or the game's end) waits here, out of sight. The
  // newest one goes on screen when she lands. A slow answer from before can
  // never overwrite a newer one.
  const holdRef = useRef(false);
  const heldRef = useRef<{ seq: number; state: State } | null>(null);
  const seqRef = useRef(0);
  const shownSeqRef = useRef(0);
  const load = useCallback(async (quiet = false) => {
    const seq = ++seqRef.current;
    try {
      const next = await call<State>('/api/doubles');
      if (seq < shownSeqRef.current) return;
      if (holdRef.current) { if (!heldRef.current || seq > heldRef.current.seq) heldRef.current = { seq, state: next }; return; }
      shownSeqRef.current = seq;
      setState(next);
    } catch (e) { if (!quiet) setError(e instanceof Error ? e.message : 'Could not open the game.'); }
  }, []);
  const release = useCallback(() => {
    holdRef.current = false;
    const held = heldRef.current;
    heldRef.current = null;
    if (held && held.seq >= shownSeqRef.current) { shownSeqRef.current = held.seq; setState(held.state); }
    else void load(true);
  }, [load]);
  useEffect(() => { void load(); }, [load]);

  // The room, the Fleet Room's way: poll while it's open (quicker while we're
  // answering), read it as she reads it, and keep the newest line in view.
  const room = state?.room ?? null;
  const [say, setSay] = useState('');
  const [railExpanded, setRailExpanded] = useState(false);
  const SendIcon = getOwnSendIcon();
  const railScrollRef = useRef<HTMLDivElement>(null);
  const railSettledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!room) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void load(true);
    }, room.pending ? 1200 : 4000);
    return () => window.clearInterval(timer);
  }, [room?.threadId, room?.pending, load]); // eslint-disable-line react-hooks/exhaustive-deps
  const latestId = room?.conversation.length ? room.conversation[room.conversation.length - 1].id : null;
  useEffect(() => {
    if (!room?.threadId || !latestId) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    markRead(room.threadId, latestId);
  }, [room?.threadId, latestId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const node = railScrollRef.current;
    if (!node) return;
    const key = room?.threadId ?? null;
    const first = railSettledRef.current !== key;
    if (first) railSettledRef.current = key;
    const frame = window.requestAnimationFrame(() => node.scrollTo({ top: node.scrollHeight, behavior: first ? 'auto' : 'smooth' }));
    return () => window.cancelAnimationFrame(frame);
  }, [room?.threadId, room?.conversation.length, room?.pending, railExpanded]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Something slipped. Try again.'); }
    finally { setBusy(false); }
  };

  // The die on screen. Only her own tap makes one, from that tap's answer, so
  // reopening the screen never replays an old roll.
  const [roll, setRoll] = useState<{ key: number; plan: number[] | null; landed: boolean } | null>(null);
  const rollD20 = async (partner: Partner) => {
    if (busy) return;
    setBusy(true); setError('');
    holdRef.current = true; heldRef.current = null;
    setRoll({ key: Date.now(), plan: null, landed: false });
    playDiceRoll();
    try {
      const res = await post<{ outcome: { faces: number[] } }>('/api/doubles/roll');
      const plan = tumblePlan(res.outcome?.faces ?? [], partner);
      if (!plan.length) throw new Error('The dice rolled off the table. Try again.');
      setRoll((r) => (r ? { ...r, plan } : r));
      void load(true); // waits behind the die
    } catch (e) {
      setRoll(null); // stop the die
      release();
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Something slipped. Try again.');
    }
  };
  const landed = () => {
    buzz('land');
    setRoll((r) => (r ? { ...r, landed: true } : r));
    release();
    setBusy(false);
  };

  const session = state?.session ?? null;
  const working = session?.rounds.find((r) => r.status === 'working') ?? null;
  const lastRolled = [...(session?.rounds ?? state?.last?.rounds ?? [])].reverse().find((r) => r.status === 'rolled') ?? null;
  const timer = useRoundTimer(working);
  // A landed die stays with its result until the next round, a new game or abandon.
  useEffect(() => { if (working && roll?.landed) setRoll(null); }, [working?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = (state?.bag ?? []).filter((b) => b.kind === 'token' && !b.usedAt);
  const loot = (state?.bag ?? []).filter((b) => b.kind === 'loot');

  const card = cn('rounded-2xl border p-4', colors.panelBg, colors.panelBorder);
  const label = cn('mb-2 block text-[11px] font-semibold uppercase tracking-[0.14em]', colors.textMuted);
  const field = cn('w-full rounded-xl border bg-transparent px-3 py-2 text-sm outline-none', colors.panelBorder, colors.textMain);
  const chip = (on: boolean) => cn('rounded-full border px-3 py-1.5 text-sm', on ? 'font-semibold' : cn(colors.panelBorder, colors.textMain));
  const chipStyle = (on: boolean) => (on ? { borderColor: accent, color: accent, backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)` } : undefined);
  const big = 'flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold disabled:opacity-50';

  const editable = state?.editable ?? FALLBACK_EDITABLE;
  const faceMax = state?.faceMax ?? 40;
  const isBlank = (n: number) => !state?.blanks || state.table[n] === state.blanks[n];
  const openEditor = () => {
    if (!state) return;
    setEditing(Object.fromEntries(editable.map((n) => [String(n), isBlank(n) ? '' : state.table[n] ?? ''])));
  };
  const saveFaces = (faces: Record<string, string>) => void act(async () => {
    await call('/api/doubles/faces', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ faces }) });
    setEditing(null);
  });
  const sendSay = () => {
    const content = say.trim();
    if (!content || !room || room.pending) return;
    setSay('');
    void act(async () => {
      try { await post('/api/doubles/say', { content }); } catch (e) { setSay(content); throw e; }
    });
  };

  const sendHuntPhoto = (file: File | undefined) => {
    if (!file || huntIndex === null || !lastRolled) return;
    const fd = new FormData();
    fd.append('photo', file, file.name);
    void act(() => call(`/api/doubles/hunt/${encodeURIComponent(lastRolled.id)}/${huntIndex}`, { method: 'POST', body: fd }));
    setHuntIndex(null);
  };

  return (
    <div className="space-y-4 p-4 pb-20">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onExit} aria-label="Back to Games" className={cn('rounded-xl border p-2', colors.panelBorder, colors.textMain)}><ArrowLeft className="h-4 w-4" /></button>
        <h3 className="flex-1 font-serif text-xl" style={{ color: accent }}>Doubles &amp; Dice</h3>
        {session && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Abandon this game?')) { setRoll(null); void act(() => post('/api/doubles/abandon')); } }} className={cn('text-xs underline', colors.textMuted)}>abandon</button>}
      </div>

      {!state && !error && <Loader2 className={cn('mx-auto h-5 w-5 animate-spin', colors.textMuted)} />}

      {state && !session && (
        <section className={card}>
          <span className={label}>Who are you doubling with?</span>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {PARTNERS.map(([id, text]) => <button key={id} type="button" onClick={() => setPartner(id)} className={chip(partner === id)} style={chipStyle(partner === id)}>{text}</button>)}
          </div>
          {partner === 'human' && <input value={friend} onChange={(e) => setFriend(e.target.value)} maxLength={40} placeholder="Their name" className={cn(field, 'mb-3')} />}
          <p className={cn('mb-3 text-xs', colors.textMuted)}>Three rounds. Do your real task on the timer, then roll the d20. Everything shows up right here, in the game room below.</p>
          <button type="button" disabled={busy} onClick={() => { setRoll(null); void act(() => post('/api/doubles/start', { partner, friend: partner === 'human' ? friend : undefined })); }} className={big} style={{ backgroundColor: accent, color: accentText }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />} Start a game
          </button>
        </section>
      )}

      {session && !working && session.rounds.length < (state?.rounds ?? 3) && (
        <section className={card}>
          <span className={label}>Round {session.rounds.length + 1} of {state?.rounds ?? 3} with {partnerName(session)}</span>
          <input value={task} onChange={(e) => setTask(e.target.value)} maxLength={300} placeholder="What are you doing this round?" className={cn(field, 'mb-2')} />
          {session.partner === 'human' && <input value={friendTask} onChange={(e) => setFriendTask(e.target.value)} maxLength={300} placeholder={`What is ${session.friend || 'your friend'} doing?`} className={cn(field, 'mb-2')} />}
          <div className="mb-3 flex items-center gap-2">
            <span className={cn('text-xs', colors.textMuted)}>Timer</span>
            <input type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={cn(field, 'w-20')} aria-label="Minutes" />
            <span className={cn('text-xs', colors.textMuted)}>minutes</span>
          </div>
          <button type="button" disabled={busy || !task.trim()} onClick={() => void act(async () => { await post('/api/doubles/round', { yourTask: task, friendTask, minutes }); setTask(''); setFriendTask(''); setMinutes(25); })} className={big} style={{ backgroundColor: accent, color: accentText }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Begin round
          </button>
        </section>
      )}

      {session && working && timer && (
        <section className={cn(card, 'text-center')}>
          <span className={label}>Round {working.round} · {working.yourTask}</span>
          <div className="my-3 font-mono text-5xl tabular-nums" style={{ color: accent }}>{timer.early ? 'done' : clock(timer.left)}</div>
          <div className="mb-3 flex justify-center gap-2">
            {!timer.done && (timer.paused
              ? <button type="button" onClick={timer.resume} className={chip(false)}><Play className="inline h-3.5 w-3.5" /> Resume</button>
              : <button type="button" onClick={timer.pause} className={chip(false)}><Pause className="inline h-3.5 w-3.5" /> Pause</button>)}
            {!timer.done && <button type="button" onClick={timer.endEarly} className={chip(false)}><Check className="inline h-3.5 w-3.5" /> Done early</button>}
          </div>
          <button type="button" disabled={busy || !timer.done} onClick={() => void rollD20(session.partner)} className={big} style={{ backgroundColor: accent, color: accentText }}>
            {busy && !roll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />} {roll && !roll.landed ? 'Rolling…' : 'Roll the d20'}
          </button>
          {!timer.done && <p className={cn('mt-2 text-[11px]', colors.textMuted)}>The roll opens when the timer ends, or tap Done early.</p>}
        </section>
      )}

      {roll && (
        <section className={cn(card, 'flex justify-center')}>
          <DiceRoll key={roll.key} plan={roll.plan} accent={accent} onTumble={() => playDiceRoll()} onSettled={landed} />
        </section>
      )}

      {lastRolled && (
        <section className={card}>
          <span className={label}>Round {lastRolled.round} rolled</span>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {lastRolled.faces.map((f, i) => <span key={i} className={cn('rounded-lg border px-2 py-1 font-mono text-sm', colors.panelBorder, colors.textMain)}>{f}</span>)}
          </div>
          {lastRolled.rewards.map((r, i) => <p key={i} className="text-lg font-semibold" style={{ color: accent }}>{r.face} · {r.name}</p>)}
          <p className={cn('mt-1 text-xs', colors.textMuted)}>{room ? "We're delivering it right here, in the game room." : "We're delivering it in your chat."}</p>
          {lastRolled.hunt && (
            <div className="mt-3 space-y-1.5">
              <span className={label}>Scavenger hunt</span>
              {lastRolled.hunt.map((h, i) => (
                <button key={i} type="button" disabled={busy || h.found} onClick={() => { setHuntIndex(i); huntInput.current?.click(); }}
                  className={cn('flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-60', colors.panelBorder, colors.textMain)}>
                  <span className={h.found ? 'line-through' : ''}>{h.item}</span>
                  {h.found ? <Check className="h-4 w-4" style={{ color: accent }} /> : <Camera className="h-4 w-4" />}
                </button>
              ))}
              <input ref={huntInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { sendHuntPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          )}
        </section>
      )}

      {state?.last && !session && state.last.status === 'done' && (
        <p className={cn('text-center text-xs', colors.textMuted)}>Last game with {partnerName(state.last)}: {state.last.rounds.map((r) => r.rewards.map((x) => x.name).join(' + ')).join(' · ')}</p>
      )}

      {state && !editing && (
        <button type="button" onClick={openEditor} className={cn('w-full text-center text-xs underline', colors.textMuted)}>Edit your table</button>
      )}

      {state && editing && (
        <section className={card}>
          <span className={label}>Your table</span>
          <p className={cn('mb-3 text-xs', colors.textMuted)}>
            Faces 1-13 are your rewards: write what each roll gives you. A face left empty stays a blank. Write "Loot drop" or
            "Scavenger hunt" on a face to bring that game piece with it.
          </p>
          <div className="space-y-2">
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
              editable.includes(n) ? (
                <label key={n} className="flex items-center gap-2">
                  <span className={cn('w-6 shrink-0 text-right text-xs font-semibold', colors.textMuted)}>{n}</span>
                  <input
                    value={editing[String(n)] ?? ''}
                    onChange={(e) => setEditing({ ...editing, [String(n)]: e.target.value })}
                    maxLength={faceMax}
                    placeholder={state.blanks?.[n] ?? `Your face ${n}`}
                    className={field}
                  />
                </label>
              ) : (
                <div key={n} className="flex items-center gap-2">
                  <span className={cn('w-6 shrink-0 text-right text-xs font-semibold', colors.textMuted)}>{n}</span>
                  <span className={cn('px-3 py-2 text-sm', colors.textMuted)}>{state.table[n]}</span>
                </div>
              )
            ))}
          </div>
          <p className={cn('mt-3 text-xs', colors.textMuted)}>11 and 14-20 are the rules of the dice, so they stay as they are.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => saveFaces(editing)} className={big} style={{ backgroundColor: accent, color: accentText }}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
            </button>
            <button type="button" disabled={busy} onClick={() => { if (window.confirm('Put every face back to its blank?')) saveFaces({}); }} className={cn(big, 'border', colors.panelBorder, colors.textMain)}>
              Reset to blanks
            </button>
          </div>
          <button type="button" disabled={busy} onClick={() => setEditing(null)} className={cn('mt-2 w-full text-center text-xs underline', colors.textMuted)}>Cancel</button>
        </section>
      )}

      {(tokens.length > 0 || loot.length > 0) && (
        <section className={card}>
          <span className={label}>Your bag</span>
          {tokens.map((t) => (
            <div key={t.id} className="mb-2">
              <button type="button" onClick={() => setCashing(cashing === t.id ? null : t.id)} className={chip(cashing === t.id)} style={chipStyle(cashing === t.id)}>🎟️ Saved for later</button>
              {cashing === t.id && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Array.from({ length: 13 }, (_, i) => i + 1).map((n) => (
                    <button key={n} type="button" disabled={busy} onClick={() => void act(async () => { await post(`/api/doubles/bag/${encodeURIComponent(t.id)}/use`, { face: n }); setCashing(null); })} className={chip(false)}>
                      {n} · {state?.table[n]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {loot.map((l) => (
            <div key={l.id} className={cn('mt-2 rounded-lg border px-3 py-2', colors.panelBorder)}>
              <p className={cn('text-sm font-semibold', colors.textMain)}>{l.name}</p>
              {l.inscription && <p className={cn('text-xs italic', colors.textMuted)}>{l.inscription}</p>}
            </div>
          ))}
        </section>
      )}

      {room && (
        <section
          className={cn(
            'flex flex-col border',
            colors.panelBg, colors.panelBorder,
            railExpanded
              ? 'fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] top-[calc(env(safe-area-inset-top)+68px)] z-[100] rounded-[calc(28px*var(--shape-scale,1))] p-4 shadow-[0_24px_70px_rgba(0,0,0,.48)]'
              : 'h-[420px] rounded-2xl p-4',
          )}
          style={railExpanded ? { backgroundColor: 'var(--custom-panelBg, var(--bytelight-surface-strong))' } : undefined}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle size={18} style={{ color: accent }} />
              <div>
                <h3 className={cn('text-[13px] font-semibold uppercase tracking-[.14em]', colors.textMain)}>The game room</h3>
                <p className={cn('mt-0.5 text-[11px]', colors.textMuted)}>Every round and every answer, kept right here</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border', colors.panelBorder, colors.textMain)}
              aria-label={railExpanded ? 'Collapse the game room' : 'Expand the game room'}
            >
              {railExpanded ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
            </button>
          </div>
          <RailConversation
            messages={room.conversation}
            companions={companions}
            pending={room.pending}
            scrollRef={railScrollRef}
            accent={accent}
            emptyText="The dice are quiet. Say something and wake them up."
            pendingText="The table is answering"
          />
          <div className="mt-3 flex gap-2">
            <textarea
              rows={1}
              value={say}
              onChange={(e) => setSay(e.target.value)}
              disabled={busy || room.pending}
              maxLength={1000}
              placeholder={room.pending ? 'We are answering…' : 'Say something at the table…'}
              className={cn('min-w-0 flex-1 resize-none rounded-2xl border bg-transparent px-4 py-3 text-[16px] leading-6 outline-none placeholder:opacity-60 disabled:opacity-55', colors.panelBorder, colors.textMain)}
            />
            <button
              type="button"
              onClick={sendSay}
              disabled={busy || room.pending || !say.trim()}
              className="flex h-12 w-12 shrink-0 items-center justify-center self-end rounded-full disabled:opacity-30"
              style={{ backgroundColor: accent, color: accentText }}
              aria-label="Say it in the game room"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendIcon size={18} />}
            </button>
          </div>
        </section>
      )}

      {error && <p className="text-center text-sm" style={{ color: '#ff6b6b' }}>{error}</p>}
    </div>
  );
}
