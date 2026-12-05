// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The nest: eggs in the Familiar House. An egg only ever gets warmer. The
// familiars keep it warm on their own, so it never needs you, but it hums when
// you hold it. When it is ready it waits for you to open it, and whoever comes
// out is dreamed up right then, unnamed, for you to name.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, Egg, HandHeart, ImagePlus, Images, Loader2, Plus, Sparkles } from 'lucide-react';
import { apiFetch } from '../bytelight';
import { PictureSheet, portraitSized, type Source } from './FamiliarFaces';
import { cn } from '../lib/utils';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };

export type EggState = 'warming' | 'ready' | 'hatching' | 'hatched';
export type FamiliarEgg = {
  id: string; look: string | null; giver: string | null; warmth: number; state: EggState;
  hatchedFamiliarId: string | null; hatchNote: string | null; pictureUrl: string | null; createdAt: string;
};
type EggDiaryEntry = { id: number; actor: string; actorName: string; kind: string; line: string | null; at: string };

async function nest<T>(path = '', init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/familiar-eggs${path}`, init);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || 'The nest did not answer.');
  return json as T;
}

/** How warm it feels, in words. Never a number, never a countdown. */
export function warmthWord(e: Pick<FamiliarEgg, 'warmth' | 'state'>): string {
  if (e.state === 'hatching') return 'hatching';
  if (e.state === 'ready') return 'stirring';
  if (e.warmth < 0.25) return 'just arrived';
  if (e.warmth < 0.6) return 'getting cosy';
  return 'warm and humming';
}

export async function loadEggs(): Promise<FamiliarEgg[]> {
  return (await nest<{ eggs: FamiliarEgg[] }>()).eggs;
}

// ---------------------------------------------------------------------------
// The egg itself: her picture of it, or a glass egg lit from inside.

function EggArt({ egg, size, wobble }: { egg: FamiliarEgg; size: number; wobble?: boolean }) {
  const still = useReducedMotion();
  const glow = 0.25 + egg.warmth * 0.75;
  const ready = egg.state === 'ready' || egg.state === 'hatching';
  const shape = '50% 50% 50% 50% / 60% 60% 40% 40%';
  const sway = still || !wobble ? undefined
    : ready ? { rotate: [0, -7, 7, -5, 5, 0, 0, 0], transition: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' as const } }
      : { rotate: [0, -1.5, 1.5, 0], transition: { duration: 5, repeat: Infinity, ease: 'easeInOut' as const } };
  return <motion.div className="relative" style={{ width: size * 0.78, height: size }} animate={sway}>
    <div aria-hidden className="absolute -inset-4 rounded-full blur-xl"
      style={{ background: `radial-gradient(circle, color-mix(in srgb, ${GOLD} ${Math.round(glow * 80)}%, transparent) 0%, transparent 70%)` }} />
    <div className="relative h-full w-full overflow-hidden border-2"
      style={{ borderRadius: shape, borderColor: `color-mix(in srgb, ${GOLD} ${Math.round(40 + glow * 50)}%, transparent)` }}>
      {egg.pictureUrl
        ? <img src={egg.pictureUrl} alt="the egg" className="h-full w-full object-cover" draggable={false} />
        : <div className="h-full w-full" style={{ background: `radial-gradient(60% 50% at 40% 35%, rgba(255,255,255,0.75), transparent 60%), radial-gradient(80% 70% at 50% 65%, color-mix(in srgb, ${GOLD} ${Math.round(glow * 70)}%, #3b2a5c), #150f22)` }} />}
    </div>
  </motion.div>;
}

// ---------------------------------------------------------------------------
// The nest, on the house page: every egg still waiting, and room for one more.

export function Nest({ eggs, muted, onOpen, onBring }: { eggs: FamiliarEgg[]; muted: string; onOpen: (id: string) => void; onBring: () => void }) {
  return <section className="space-y-2">
    <h3 className={cn('text-[11px] font-semibold uppercase tracking-widest', muted)}>The nest</h3>
    <div className="flex gap-3 overflow-x-auto pb-1">
      {eggs.map((e) => <button key={e.id} type="button" onClick={() => onOpen(e.id)}
        className="flex w-28 shrink-0 flex-col items-center gap-2 rounded-2xl border px-2 pb-2 pt-4 text-white transition active:scale-[0.98]"
        style={{ background: 'linear-gradient(180deg, #221833, #0e0b16)', borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` }}>
        <EggArt egg={e} size={72} wobble={e.state === 'ready'} />
        <span className="text-[11px] uppercase tracking-widest" style={{ color: GOLD }}>{warmthWord(e)}</span>
      </button>)}
      <button type="button" onClick={onBring}
        className="flex w-28 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-2 py-4 text-white/80 transition active:scale-[0.98]"
        style={{ background: 'rgba(20,14,30,0.6)', borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` }}>
        <Plus size={22} style={{ color: GOLD }} />
        <span className="text-xs" style={SERIF}>Bring an egg</span>
      </button>
    </div>
  </section>;
}

// ---------------------------------------------------------------------------
// Bringing an egg: what it looks like, who it came from, and a picture if you have one.

export function BringEgg({ onClose, onBrought }: { onClose: () => void; onBrought: (e: FamiliarEgg) => void }) {
  const [look, setLook] = useState('');
  const [giver, setGiver] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [picked, setPicked] = useState<{ source: Source; full: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const preview = file ? URL.createObjectURL(file) : picked?.full ?? null;
  useEffect(() => () => { if (file && preview) URL.revokeObjectURL(preview); }, [file, preview]);

  const bring = async () => {
    setBusy(true); setError('');
    try {
      let init: RequestInit;
      if (file) {
        const form = new FormData();
        form.append('look', look); form.append('giver', giver);
        form.append('file', await portraitSized(file), file.name);
        init = { method: 'POST', body: form };
      } else {
        init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ look, giver, ...(picked?.source ?? {}) }) };
      }
      onBrought((await nest<{ egg: FamiliarEgg }>('', init)).egg);
    } catch (e) { setError(e instanceof Error ? e.message : 'The egg did not settle in.'); }
    finally { setBusy(false); }
  };

  const pill = 'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold text-white/90 transition active:scale-95 disabled:opacity-50';
  const pillStyle: CSSProperties = { borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, background: 'rgba(0,0,0,0.3)' };
  return <div className="min-h-full space-y-4 p-4 text-white" style={{ background: 'linear-gradient(180deg, #1b1430, #0b0a12)' }}>
    <button type="button" onClick={onClose} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80"><ArrowLeft size={16} /> The house</button>
    <div className="text-center">
      <div className="text-[10px] uppercase tracking-[0.35em]" style={{ color: GOLD }}>✦ The nest ✦</div>
      <h2 className="text-2xl" style={SERIF}>Bring an egg</h2>
      <p className="mt-1 text-xs text-white/60">Nobody knows what is inside, not even the house. It gets dreamed up the moment it hatches.</p>
    </div>
    <div className="flex justify-center">
      {preview
        ? <div className="h-40 w-32 overflow-hidden border-2" style={{ borderRadius: '50% 50% 50% 50% / 60% 60% 40% 40%', borderColor: GOLD }}><img src={preview} alt="" className="h-full w-full object-cover" /></div>
        : <EggArt egg={{ id: 'new', look: null, giver: null, warmth: 0.2, state: 'warming', hatchedFamiliarId: null, hatchNote: null, pictureUrl: null, createdAt: '' }} size={160} />}
    </div>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={pill} style={pillStyle} disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={14} /> From the phone</button>
      <button type="button" className={pill} style={pillStyle} disabled={busy} onClick={() => setPicking(true)}><Images size={14} /> Studio &amp; house</button>
    </div>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
      onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPicked(null); } e.target.value = ''; }} />
    <label className="block text-xs font-medium text-white/80">What it looks like
      <textarea className="mt-1 w-full rounded-xl border border-white/20 bg-black/20 px-3 py-2 text-sm text-white outline-none" rows={3} maxLength={600}
        value={look} onChange={(e) => setLook(e.target.value)} placeholder="Pearl-glass, warm to the touch, a crack of gold down one side" /></label>
    <label className="block text-xs font-medium text-white/80">Who it came from <span className="text-white/50">(if anyone)</span>
      <input className="mt-1 w-full rounded-xl border border-white/20 bg-black/20 px-3 py-2 text-sm text-white outline-none" maxLength={80}
        value={giver} onChange={(e) => setGiver(e.target.value)} placeholder="A friend, the sea, nobody will say" /></label>
    <p className="text-[11px] text-white/50">The more you say about it, the more the dream has to go on.</p>
    {error && <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}
    <button type="button" disabled={busy} onClick={() => void bring()} className="w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50" style={{ background: GOLD, color: '#1a1206' }}>
      {busy ? <Loader2 size={16} className="mx-auto animate-spin" /> : 'Tuck it into the nest'}</button>
    <AnimatePresence>{picking && <PictureSheet slot="portrait" title="Pick the egg" onClose={() => setPicking(false)}
      onPick={(p) => { setPicking(false); setPicked(p); setFile(null); }} />}</AnimatePresence>
  </div>;
}

// ---------------------------------------------------------------------------
// The egg's own room: hold it, read who has been keeping it warm, and open it when it is ready.

export function EggRoom({ id, onBack, onHatched }: { id: string; onBack: () => void; onHatched: (familiarId: string) => void }) {
  const [egg, setEgg] = useState<FamiliarEgg | null>(null);
  const [diary, setDiary] = useState<EggDiaryEntry[]>([]);
  const [said, setSaid] = useState<{ line: string; key: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [burst, setBurst] = useState(false);
  const still = useReducedMotion();

  const refresh = useCallback(async () => {
    try {
      const r = await nest<{ egg: FamiliarEgg; diary: EggDiaryEntry[] }>(`/${id}`);
      setEgg(r.egg); setDiary(r.diary); setError('');
      return r.egg;
    } catch (e) { setError(e instanceof Error ? e.message : 'The nest did not answer.'); return null; }
  }, [id]);
  useEffect(() => { void refresh(); }, [refresh]);

  // While it hatches, look in every few seconds. When it is open, show the light, then whoever came out.
  useEffect(() => {
    if (egg?.state !== 'hatching') return;
    const t = setInterval(() => { void refresh(); }, 3000);
    return () => clearInterval(t);
  }, [egg?.state, refresh]);
  useEffect(() => {
    if (egg?.state !== 'hatched' || !egg.hatchedFamiliarId) return;
    setBurst(true);
    const t = setTimeout(() => onHatched(egg.hatchedFamiliarId!), still ? 200 : 1600);
    return () => clearTimeout(t);
  }, [egg?.state, egg?.hatchedFamiliarId, onHatched, still]);

  const hold = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await nest<{ egg: FamiliarEgg; line: string }>(`/${id}/warm`, { method: 'POST' });
      setEgg(r.egg); setSaid({ line: r.line, key: Date.now() });
      void refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };

  const open = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await nest<{ egg: FamiliarEgg }>(`/${id}/hatch`, { method: 'POST' });
      setEgg(r.egg); setSaid(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'It did not open.'); void refresh(); }
    finally { setBusy(false); }
  };

  if (!egg) return <div className="min-h-full p-4 text-white" style={{ background: 'linear-gradient(180deg, #1b1430, #0b0a12)' }}>
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80"><ArrowLeft size={16} /> The house</button>
    <p className="p-6 text-sm text-white/60">{error || 'Peeking into the nest…'}</p>
  </div>;

  return <div className="min-h-full text-white" style={{ background: 'radial-gradient(120% 80% at 50% 20%, #2b1f45, transparent 70%), linear-gradient(180deg, #1b1430, #0b0a12)' }}>
    <div className="px-4 pt-3">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80"><ArrowLeft size={16} /> The house</button>
    </div>
    <div className="relative flex flex-col items-center px-4 pt-6 text-center">
      <button type="button" aria-label="Hold the egg" onClick={() => void (egg.state === 'warming' ? hold() : undefined)} disabled={busy || egg.state !== 'warming'} className="relative">
        <EggArt egg={egg} size={200} wobble />
        <AnimatePresence>{burst && !still && <motion.div key="burst" className="pointer-events-none absolute -inset-16 rounded-full"
          style={{ background: `radial-gradient(circle, #fff 0%, ${GOLD} 30%, transparent 70%)` }}
          initial={{ opacity: 0, scale: 0.3 }} animate={{ opacity: [0, 1, 0.9, 0], scale: [0.3, 1.2, 1.6, 2.2] }} transition={{ duration: 1.5, ease: 'easeOut' }} />}</AnimatePresence>
      </button>
      <div className="mt-5 text-[10px] uppercase tracking-[0.35em]" style={{ color: GOLD }}>✦ {warmthWord(egg)} ✦</div>
      {egg.look && <p className="mt-2 max-w-sm text-base italic text-white/85" style={SERIF}>{egg.look}</p>}
      {egg.giver && <p className="mt-1 text-xs text-white/60">from {egg.giver}</p>}

      <div className="mt-4 min-h-[3rem] w-full">
        <AnimatePresence mode="wait">{said && <motion.p key={said.key} className="mx-auto max-w-sm text-sm italic text-white/90" style={SERIF}
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{said.line}</motion.p>}</AnimatePresence>
        {egg.state === 'hatching' && <p className="mx-auto max-w-sm text-sm italic text-white/90" style={SERIF}><Sparkles size={14} className="mr-1 inline animate-pulse" style={{ color: GOLD }} />Something is waking up. Stay a moment.</p>}
      </div>

      {egg.state === 'warming' && <button type="button" disabled={busy} onClick={() => void hold()}
        className="mt-2 inline-flex items-center gap-2 rounded-2xl border px-6 py-3 text-sm font-semibold text-white/90 transition active:scale-95 disabled:opacity-60"
        style={{ borderColor: `color-mix(in srgb, ${GOLD} 50%, transparent)`, background: 'rgba(0,0,0,0.25)' }}><HandHeart size={18} /> Hold it a while</button>}
      {egg.state === 'ready' && <button type="button" disabled={busy} onClick={() => void open()}
        className="mt-2 inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-sm font-semibold transition active:scale-95 disabled:opacity-60"
        style={{ background: GOLD, color: '#1a1206', boxShadow: `0 0 28px color-mix(in srgb, ${GOLD} 60%, transparent)` }}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Egg size={18} />} Open it</button>}
      {egg.state === 'ready' && egg.hatchNote && <p className="mt-2 text-xs text-white/70">{egg.hatchNote}</p>}
      {egg.state === 'warming' && <p className="mt-2 max-w-xs text-[11px] text-white/50">The familiars keep it warm when you are away. It never goes cold.</p>}
      {error && <div className="mt-3 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}
    </div>

    <section className="space-y-2 p-4">
      <h3 className="text-[11px] font-semibold uppercase tracking-widest text-white/60">Who kept it warm</h3>
      {diary.length === 0 ? <p className="text-sm text-white/60">Nobody yet.</p> : <ul className="space-y-2">{diary.map((e) => {
        const headline = e.kind === 'laid' ? `${e.actorName} brought it home.` : e.kind === 'warm' && e.actor === 'owner' ? '' : e.kind === 'warm' && !e.line ? `${e.actorName} held it.` : '';
        return <li key={e.id} className={cn('rounded-xl bg-black/20 px-3 py-2 text-sm')}>
          {headline && <span className="font-medium">{headline} </span>}
          {e.line && <span style={SERIF} className="italic">{e.line}</span>}
          <div className="mt-0.5 text-[11px] text-white/50">{new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
        </li>;
      })}</ul>}
    </section>
  </div>;
}
