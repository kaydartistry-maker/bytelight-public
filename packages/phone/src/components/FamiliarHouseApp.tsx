// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House: everyone who lives here, each in a room of their own.
// Tap a familiar's portrait to boop it. Nothing here ever counts how long you
// were gone; the diary only tells you what they got up to.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from 'motion/react';
import { ArrowLeft, Archive, Cookie, Fingerprint, Heart, ImageIcon, MessageCircle, Palette, PawPrint, Sparkles } from 'lucide-react';
import { AppShell } from './AppShell';
import { FacesPanel, LoopStage } from './FamiliarFaces';
import { BringEgg, EggRoom, Nest, loadEggs, type FamiliarEgg } from './FamiliarEggs';
import { KeeperGames } from './FamiliarGames';
import { Bonds, type Bond } from './FamiliarBonds';
import { Cabinet, GiftsWaiting, GiveBox, Hoard, type Trinket, type WaitingGift } from './FamiliarShiny';
import { apiFetch } from '../bytelight';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';

type Mood = 'content' | 'playful' | 'mischievous' | 'sleepy' | 'peckish' | 'curious' | 'affectionate' | 'grumpy' | 'startled' | 'wired';
type Action = 'feed' | 'cuddle' | 'play' | 'talk' | 'boop';
type Outcome = 'loved' | 'tolerated' | 'refused' | 'bit';

export type Familiar = {
  id: string; name: string | null; shownName: string | null; aka: string | null;
  species: string | null; role: string | null; temperamentWords: string | null; gifts: string[];
  favoriteOffering: string | null; habitat: string | null; threatLevel: string | null;
  householdNote: string | null; hatchedFrom: string | null;
  mood: Mood; moodWord: string; roomColors: string[]; portraitUrl: string | null; arrivedAt: string;
  loopUrl: string | null; loopKind: 'video' | 'image' | null;
};
type DiaryEntry = {
  id: number; familiarId: string; familiarName?: string | null; actor: string; actorName: string;
  kind: string; outcome: Outcome | null; line: string | null; at: string;
};

/** Each mood's light. A familiar's own words for the mood come from its card. */
export const MOOD_GLOW: Record<Mood, string> = {
  content: '#c9a7ff', playful: '#ffd36b', mischievous: '#ff7ad9', sleepy: '#7d8bd6', peckish: '#ffb36b',
  curious: '#6be3ff', affectionate: '#ff9fb8', grumpy: '#ff5a4f', startled: '#ffffff', wired: '#7dffb0',
};

const ACTIONS: Array<{ id: Action; label: string; icon: typeof Heart }> = [
  { id: 'feed', label: 'Feed', icon: Cookie },
  { id: 'cuddle', label: 'Cuddle', icon: Heart },
  { id: 'play', label: 'Play', icon: Sparkles },
  { id: 'talk', label: 'Talk', icon: MessageCircle },
  { id: 'boop', label: 'Boop', icon: Fingerprint },
];

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };

async function house<T>(path = '', init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/familiars${path}`, init);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || 'The Familiar House could not open. If it is brand new, the house may need a restart.');
  return json as T;
}
const send = (body: unknown, method = 'POST'): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** "a few minutes ago", "yesterday" */
export function whenSaid(at: string, now = Date.now()): string {
  const ms = now - new Date(at).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 2) return 'just now';
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** The room's light: its two colours, or a deep glass dusk when none are picked yet. */
export function roomBackground(colors: string[]): string {
  const [a = '#1b1430', b = '#0b0a12'] = colors;
  return `radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, ${a} 70%, transparent), transparent 70%), linear-gradient(180deg, ${a}, ${b})`;
}

export function FamiliarHouseApp({ onClose, themeConfig, themeMode }: { onClose: () => void; themeConfig: ThemeConfig; themeMode: 'light' | 'dark' }) {
  const colors = themeConfig[themeMode];
  const [familiars, setFamiliars] = useState<Familiar[] | null>(null);
  const [diary, setDiary] = useState<DiaryEntry[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [eggs, setEggs] = useState<FamiliarEgg[]>([]);
  const [eggView, setEggView] = useState<{ id: string } | 'bring' | null>(null);
  const [gifts, setGifts] = useState<WaitingGift[]>([]);
  const [cabinet, setCabinet] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await house<{ familiars: Familiar[]; diary: DiaryEntry[]; gifts?: WaitingGift[] }>();
      setFamiliars(r.familiars); setDiary(r.diary); setGifts(r.gifts ?? []); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    // The nest is its own door: if it is new and not open yet, the house still shows.
    try { setEggs(await loadEggs()); } catch { /* the nest stays as it was */ }
  }, []);
  const hatched = useCallback((familiarId: string) => { setEggView(null); void load().then(() => setOpenId(familiarId)); }, [load]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);

  const open = familiars?.find((f) => f.id === openId) ?? null;
  const changed = useCallback((f: Familiar) => setFamiliars((list) => list?.map((x) => (x.id === f.id ? f : x)) ?? list), []);
  const muted = colors.textMuted;

  const nest = <Nest eggs={eggs} muted={muted} onOpen={(id) => setEggView({ id })} onBring={() => setEggView('bring')} />;
  let body: ReactNode = <p className={cn('p-6 text-sm', muted)}>Letting you in…</p>;
  if (cabinet) {
    body = <Cabinet onBack={() => setCabinet(false)} />;
  } else if (eggView === 'bring') {
    body = <BringEgg onClose={() => setEggView(null)} onBrought={(e) => { setEggs((list) => [...list, e]); setEggView({ id: e.id }); }} />;
  } else if (eggView) {
    body = <EggRoom id={eggView.id} onBack={() => { setEggView(null); void load(); }} onHatched={hatched} />;
  } else if (familiars && familiars.length === 0) {
    body = <div className="space-y-6 p-4">
      <p className={cn('text-sm', muted)}>The house is quiet. Nobody has moved in yet.</p>
      {nest}
    </div>;
  } else if (familiars && open) {
    body = <Room familiar={open} muted={muted} onBack={() => { setOpenId(null); void load(); }}
      onChanged={changed} />;
  } else if (familiars) {
    body = <div className="space-y-6 p-4">
      <GiftsWaiting gifts={gifts} muted={muted} onAnswered={setGifts} />
      {nest}
      <div className="grid grid-cols-2 gap-3">
        {familiars.map((f) => <HouseCard key={f.id} familiar={f} onOpen={() => setOpenId(f.id)} />)}
      </div>
      {diary.length > 0 && <section className="space-y-2">
        <h3 className={cn('text-[11px] font-semibold uppercase tracking-widest', muted)}>Around the house</h3>
        <Diary entries={diary.slice(0, 15)} muted={muted} />
      </section>}
      <button type="button" onClick={() => setCabinet(true)} className="mx-auto flex items-center gap-2 rounded-xl border px-4 py-2 text-sm"
        style={{ ...SERIF, borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` }}><Archive size={15} style={{ color: GOLD }} /> Your cabinet</button>
    </div>;
  }

  return <AppShell title="Familiars" icon={PawPrint} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode} bodyClassName="p-0">
    {error && <div className="mx-4 mt-3 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}
    {body}
  </AppShell>;
}

function HouseCard({ familiar: f, onOpen }: { familiar: Familiar; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className="overflow-hidden rounded-2xl border text-left text-white shadow-lg transition active:scale-[0.98]"
    style={{ background: roomBackground(f.roomColors), borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` }}>
    <div className="flex justify-center pt-4"><Portrait familiar={f} size={96} /></div>
    <div className="px-3 pb-3 pt-2 text-center">
      <div className="truncate text-base font-semibold" style={SERIF}>{f.shownName || f.name || 'Unnamed'}</div>
      <div className="truncate text-[11px] uppercase tracking-widest" style={{ color: MOOD_GLOW[f.mood] }}>{f.moodWord}</div>
      {(f.name ? f.habitat : f.species) && <div className="mt-0.5 truncate text-[11px] text-white/60">{f.name ? f.habitat : f.species}</div>}
    </div>
  </button>;
}

/** A portrait in its mood light. With no picture yet, the first letter of its name, in glass. */
function Portrait({ familiar: f, size, controls }: { familiar: Familiar; size: number; controls?: ReturnType<typeof useAnimationControls> }) {
  const glow = MOOD_GLOW[f.mood];
  const still = useReducedMotion();
  return <motion.div animate={controls} className="relative shrink-0 rounded-full" style={{ width: size, height: size }}>
    <motion.div aria-hidden className="absolute -inset-1 rounded-full"
      style={{ background: `radial-gradient(circle, ${glow} 0%, transparent 70%)` }}
      animate={still ? { opacity: 0.55 } : { opacity: [0.35, 0.7, 0.35], scale: [1, 1.06, 1] }}
      transition={still ? undefined : { duration: f.mood === 'sleepy' ? 6 : 3.2, repeat: Infinity, ease: 'easeInOut' }} />
    <div className="relative h-full w-full overflow-hidden rounded-full border-2" style={{ borderColor: `color-mix(in srgb, ${glow} 80%, ${GOLD})` }}>
      {f.portraitUrl
        ? <img src={f.portraitUrl} alt={f.name ?? 'a familiar'} className="h-full w-full object-cover" draggable={false} />
        : <div className="flex h-full w-full items-center justify-center bg-white/10 text-white/90" style={{ ...SERIF, fontSize: size * 0.42 }}>{(f.name || '?').charAt(0)}</div>}
    </div>
  </motion.div>;
}

function Room({ familiar: f, muted, onBack, onChanged }: { familiar: Familiar; muted: string; onBack: () => void; onChanged: (f: Familiar) => void }) {
  const [diary, setDiary] = useState<DiaryEntry[]>([]);
  const [hoard, setHoard] = useState<Trinket[]>([]);
  const [bonds, setBonds] = useState<Bond[]>([]);
  const [said, setSaid] = useState<{ line: string; outcome: Outcome; key: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<'room' | 'faces' | null>(null);
  const [error, setError] = useState('');
  const controls = useAnimationControls();
  const still = useReducedMotion();
  const sparkKey = useRef(0);
  const [sparks, setSparks] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await house<{ familiar: Familiar; diary: DiaryEntry[]; hoard?: Trinket[]; bonds?: Bond[] }>(`/${f.id}`);
      setDiary(r.diary); setHoard(r.hoard ?? []); setBonds(r.bonds ?? []); onChanged(r.familiar);
      // Just out of the shell and not yet named: the first thing she sees is how it came out.
      const first = r.diary[0];
      if (!r.familiar.name && first?.kind === 'hatched' && first.line) setSaid((s) => s ?? { line: first.line!, outcome: 'loved', key: first.id });
    } catch { /* keep what we have */ }
  }, [f.id, onChanged]);
  useEffect(() => { void refresh(); }, [refresh]);

  const react = async (outcome: Outcome, action: Action) => {
    if (still) return;
    if (outcome === 'bit') {
      await controls.start({ x: [0, -12, 12, -9, 9, -4, 0], rotate: [0, -4, 4, -3, 3, 0], transition: { duration: 0.45 } });
    } else if (outcome === 'refused') {
      await controls.start({ x: [0, 18, 18, 0], scale: [1, 0.94, 0.94, 1], transition: { duration: 0.7 } });
    } else if (action === 'boop' || outcome === 'loved') {
      sparkKey.current += 1; setSparks(sparkKey.current);
      await controls.start({ rotate: [0, -9, 9, -6, 6, -2, 0], scale: [1, 1.1, 0.94, 1.05, 0.98, 1], y: [0, -6, 0, -3, 0], transition: { duration: 0.6, ease: 'easeOut' } });
    } else {
      await controls.start({ scale: [1, 0.97, 1.02, 1], transition: { duration: 0.4 } });
    }
  };

  const act = async (action: Action) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await house<{ familiar: Familiar; outcome: Outcome; line: string }>(`/${f.id}/act`, send({ action }));
      onChanged(r.familiar);
      setSaid({ line: r.line, outcome: r.outcome, key: Date.now() });
      void react(r.outcome, action);
      void refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };

  const glow = MOOD_GLOW[f.mood];
  return <div className="min-h-full text-white" style={{ background: roomBackground(f.roomColors) }}>
    <div className="flex items-center justify-between px-4 pt-3">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80"><ArrowLeft size={16} /> The house</button>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setPanel((p) => (p === 'faces' ? null : 'faces'))} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80" aria-expanded={panel === 'faces'}><ImageIcon size={16} /> Faces</button>
        <button type="button" onClick={() => setPanel((p) => (p === 'room' ? null : 'room'))} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80" aria-expanded={panel === 'room'}><Palette size={16} /> The room</button>
      </div>
    </div>

    {panel === 'room' && <RoomPainter familiar={f} onSaved={(nf) => { onChanged(nf); setPanel(null); }} />}
    {panel === 'faces' && <FacesPanel<Familiar> owner={f} onHung={onChanged} />}

    <LoopStage owner={f} glow={MOOD_GLOW[f.mood]} />

    <div className={cn('relative flex flex-col items-center px-4 text-center', f.loopUrl ? '-mt-16 pt-0' : 'pt-4')}>
      <div className="relative">
        <button type="button" aria-label={`Boop ${f.name ?? 'the familiar'}`} onClick={() => void act('boop')} disabled={busy} className="rounded-full">
          <Portrait familiar={f} size={180} controls={controls} />
        </button>
        <AnimatePresence>{sparks !== null && !still && <Sparks key={sparks} color={glow} onDone={() => setSparks(null)} />}</AnimatePresence>
        <AnimatePresence>{said?.outcome === 'bit' && !still && <motion.div key={said.key} className="pointer-events-none absolute -right-4 top-2 rotate-12 text-2xl font-black tracking-wider"
          style={{ color: '#ffe08a', textShadow: '0 2px 8px #000' }} initial={{ opacity: 0, scale: 0.5, y: 10 }} animate={{ opacity: 1, scale: 1.1, y: -10 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>CHOMP</motion.div>}</AnimatePresence>
      </div>
      <h2 className="mt-4 text-3xl font-semibold" style={SERIF}>{f.shownName || f.name || 'Unnamed'}</h2>
      {!f.name && <Namer familiar={f} onNamed={onChanged} />}
      {f.shownName && f.name && f.shownName !== f.name && <div className="text-xs text-white/60">(otherwise known as {f.name})</div>}
      {f.aka && <div className="text-sm text-white/70" style={SERIF}>aka {f.aka}</div>}
      <div className="mt-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-widest"
        style={{ background: `color-mix(in srgb, ${glow} 22%, transparent)`, color: glow, boxShadow: `0 0 18px color-mix(in srgb, ${glow} 45%, transparent)` }}>{f.moodWord}</div>

      <div className="mt-4 min-h-[3rem] w-full">
        <AnimatePresence mode="wait">{said && <motion.p key={said.key} className="mx-auto max-w-sm text-sm italic text-white/90" style={SERIF}
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{said.line}</motion.p>}</AnimatePresence>
      </div>

      <div className="mt-2 grid w-full max-w-md grid-cols-5 gap-2">
        {ACTIONS.map(({ id, label, icon: Icon }) => <button key={id} type="button" disabled={busy} onClick={() => void act(id)}
          className="flex flex-col items-center gap-1 rounded-2xl border py-2 text-[11px] font-semibold text-white/90 transition active:scale-95 disabled:opacity-60"
          style={{ borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, background: 'rgba(0,0,0,0.25)' }}>
          <Icon size={18} />{id === 'feed' && f.favoriteOffering ? 'Offer' : label}</button>)}
      </div>
      {f.favoriteOffering && <div className="mt-1 text-[11px] text-white/50">Offer brings {f.favoriteOffering}.</div>}
      <GiveBox familiarId={f.id} onGiven={(r) => {
        onChanged(r.familiar as Familiar); setHoard(r.hoard);
        setSaid({ line: r.line, outcome: r.outcome === 'declined' ? 'refused' : 'loved', key: Date.now() });
        void refresh();
      }} />
      {error && <div className="mt-3 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}
    </div>

    <div className="space-y-5 p-4">
      <KeeperGames familiarId={f.id} refName={f.name || (f.species ? `The ${f.species}` : 'The familiar')} />
      <BestiaryCard familiar={f} />
      <Hoard items={hoard} name={f.name || (f.species ? `the ${f.species}` : 'they')} />
      <Bonds familiarId={f.id} bonds={bonds} name={f.name || (f.species ? `The ${f.species}` : 'They')}
        onVisited={(_line, next) => { setBonds(next); void refresh(); }} />
      <section className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-widest text-white/60">The diary</h3>
        {diary.length === 0 ? <p className="text-sm text-white/60">Nothing written yet.</p> : <Diary entries={diary} muted="text-white/60" name={f.name || (f.species ? `the ${f.species}` : 'them')} />}
      </section>
    </div>
  </div>;
}

function Sparks({ color, onDone }: { color: string; onDone: () => void }) {
  const bits = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2);
  return <div className="pointer-events-none absolute inset-0">
    {bits.map((a, i) => <motion.span key={i} className="absolute left-1/2 top-1/2 h-2 w-2 rounded-full" style={{ background: i % 2 ? color : GOLD, boxShadow: `0 0 8px ${color}` }}
      initial={{ x: 0, y: 0, opacity: 1, scale: 1 }} animate={{ x: Math.cos(a) * 120, y: Math.sin(a) * 120, opacity: 0, scale: 0.4 }}
      transition={{ duration: 0.7, ease: 'easeOut' }} onAnimationComplete={i === 0 ? onDone : undefined} />)}
  </div>;
}

/** The Bestiary card, as she wrote it. */
function BestiaryCard({ familiar: f }: { familiar: Familiar }) {
  const rows: Array<[string, string | null]> = [
    ['Species', f.species], ['Role', f.role], ['Temperament', f.temperamentWords],
    ['Gifts', f.gifts.length ? f.gifts.join(' · ') : null], ['Favorite Offering', f.favoriteOffering],
    ['Habitat', f.habitat], ['Threat Level', f.threatLevel], ['Hatched from', f.hatchedFrom], ['Household Note', f.householdNote],
  ];
  const shown = rows.filter(([, v]) => v);
  if (shown.length === 0) return null;
  return <div className="rounded-2xl border p-4" style={{ background: 'rgba(8,6,12,0.72)', borderColor: `color-mix(in srgb, ${GOLD} 60%, transparent)` }}>
    <div className="mb-3 text-center text-[10px] uppercase tracking-[0.35em]" style={{ color: GOLD }}>✦ The Bestiary ✦</div>
    <dl className="divide-y" style={{ borderColor: `color-mix(in srgb, ${GOLD} 20%, transparent)` }}>
      {shown.map(([k, v]) => <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5" style={{ borderColor: `color-mix(in srgb, ${GOLD} 18%, transparent)` }}>
        <dt className="text-xs" style={{ ...SERIF, color: '#e7a8c0' }}>{k}</dt>
        <dd className={cn('text-sm text-white/90', k === 'Threat Level' && 'font-semibold uppercase tracking-wider')} style={k === 'Household Note' ? { ...SERIF, fontStyle: 'italic' } : SERIF}>{v}</dd>
      </div>)}
    </dl>
  </div>;
}

/** In the house diary each entry names its familiar; in a room, `name` is the room's own. */
function Diary({ entries, muted, name }: { entries: DiaryEntry[]; muted: string; name?: string }) {
  const verb: Record<string, string> = { feed: 'fed', cuddle: 'cuddled', play: 'played with', talk: 'talked to', boop: 'booped' };
  return <ul className="space-y-2">{entries.map((e) => {
    const who = name ?? e.familiarName ?? 'them';
    let headline = '';
    if (e.kind === 'arrived') headline = `${who} moved in.`;
    else if (e.kind === 'hatched') headline = `${who} hatched.`;
    else if (verb[e.kind]) headline = `${e.actorName} ${verb[e.kind]} ${who}.`;
    return <li key={e.id} className="rounded-xl bg-black/20 px-3 py-2 text-sm">
      {headline && <span className="font-medium">{headline} </span>}
      {e.line && <span style={SERIF} className="italic">{e.line}</span>}
      <div className={cn('mt-0.5 text-[11px]', muted)}>{whenSaid(e.at)}</div>
    </li>;
  })}</ul>;
}

/** For one who arrived unnamed. No rush: the box just waits here until she is ready. */
function Namer({ familiar: f, onNamed }: { familiar: Familiar; onNamed: (f: Familiar) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await house<{ familiar: Familiar }>(`/${f.id}/name`, send({ name }, 'PUT')); onNamed(r.familiar); }
    catch { /* stays unnamed for now */ }
    finally { setBusy(false); }
  };
  return <div className="mt-2 flex w-full max-w-xs gap-2">
    <input className="min-w-0 flex-1 rounded-xl border border-white/25 bg-black/20 px-3 py-2 text-sm text-white outline-none" maxLength={80} value={name}
      onChange={(e) => setName(e.target.value)} placeholder="Waiting for a name" />
    <button type="button" disabled={busy || !name.trim()} onClick={() => void save()} className="rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50" style={{ background: GOLD, color: '#1a1206' }}>Name</button>
  </div>;
}

function RoomPainter({ familiar: f, onSaved }: { familiar: Familiar; onSaved: (f: Familiar) => void }) {
  const [habitat, setHabitat] = useState(f.habitat ?? '');
  const [a, setA] = useState(f.roomColors[0] ?? '#2a1b46');
  const [b, setB] = useState(f.roomColors[1] ?? '#0b0a12');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await house<{ familiar: Familiar }>(`/${f.id}/room`, send({ habitat, roomColors: [a, b] }, 'PUT')); onSaved(r.familiar); }
    catch { /* the room keeps its old paint */ }
    finally { setBusy(false); }
  };
  return <div className="mx-4 mt-3 space-y-3 rounded-2xl border p-4" style={{ background: 'rgba(0,0,0,0.45)', borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)` }}>
    <label className="block text-xs font-medium text-white/80">The room is called
      <input className="mt-1 w-full rounded-xl border border-white/20 bg-transparent px-3 py-2 text-sm text-white outline-none" maxLength={120} value={habitat} onChange={(e) => setHabitat(e.target.value)} placeholder="The Moss Alcove" /></label>
    <div className="flex items-center gap-4 text-xs text-white/80">
      <label className="flex items-center gap-2">Light <input type="color" value={a} onChange={(e) => setA(e.target.value)} className="h-8 w-10 rounded" /></label>
      <label className="flex items-center gap-2">Shadow <input type="color" value={b} onChange={(e) => setB(e.target.value)} className="h-8 w-10 rounded" /></label>
      <div className="h-8 flex-1 rounded-lg border border-white/20" style={{ background: roomBackground([a, b]) }} />
    </div>
    <button type="button" disabled={busy} onClick={() => void save()} className="w-full rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50" style={{ background: GOLD, color: '#1a1206' }}>Paint the room</button>
  </div>;
}
