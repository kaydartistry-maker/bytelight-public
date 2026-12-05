// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shiny things in the Familiar House: gifts left out for you, your cabinet of
// the ones you kept, each familiar's hoard, and the box for giving them
// something. Keeping a gift and letting them keep it are both good answers.
import { useEffect, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Gift, Loader2, Sparkle } from 'lucide-react';
import { apiFetch } from '../bytelight';
import { cn } from '../lib/utils';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };

export type Trinket = {
  id: number; content: string; kind: 'overheard' | 'found' | 'given'; fromActor: string | null;
  treasured: boolean; foundAt: string; keptAt: string | null;
};
export type WaitingGift = Trinket & { familiarId: string; familiarName: string; portraitUrl: string | null };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/familiars${path}`, init);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || 'Something went wrong.');
  return json as T;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** How a thing is written: overheard words in quotes, everything else as it is. */
export const shown = (t: Pick<Trinket, 'kind' | 'content'>) => (t.kind === 'overheard' ? `“${t.content}”` : t.content);

// ---------------------------------------------------------------------------
// Left for you: the gifts waiting on the house page.

export function GiftsWaiting({ gifts, muted, onAnswered }: { gifts: WaitingGift[]; muted: string; onAnswered: (gifts: WaitingGift[]) => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [said, setSaid] = useState<{ line: string; key: number } | null>(null);
  const answer = async (g: WaitingGift, keep: boolean) => {
    setBusy(g.id);
    try {
      const r = await call<{ line: string; gifts: WaitingGift[] }>(`/gifts/${g.id}`, post({ keep }));
      setSaid({ line: r.line, key: Date.now() });
      onAnswered(r.gifts);
    } catch { /* it stays waiting; nothing lost */ }
    finally { setBusy(null); }
  };
  if (gifts.length === 0 && !said) return null;
  return <section className="space-y-2">
    <h3 className={cn('text-[11px] font-semibold uppercase tracking-widest', muted)}>Left for you</h3>
    <AnimatePresence initial={false}>{gifts.map((g) => <motion.div key={g.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }}
      className="flex items-center gap-3 rounded-2xl border p-3 text-white" style={{ background: 'linear-gradient(135deg, #2a1d40, #120d1c)', borderColor: `color-mix(in srgb, ${GOLD} 50%, transparent)` }}>
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border" style={{ borderColor: GOLD }}>
        {g.portraitUrl ? <img src={g.portraitUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center bg-white/10"><Gift size={18} /></div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-white/60">{g.familiarName} left you</div>
        <div className="text-base leading-snug" style={SERIF}>{shown(g)}</div>
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy !== null} onClick={() => void answer(g, true)} className="rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: GOLD, color: '#1a1206' }}>
            {busy === g.id ? <Loader2 size={14} className="animate-spin" /> : 'Keep it'}</button>
          <button type="button" disabled={busy !== null} onClick={() => void answer(g, false)} className="rounded-xl border px-3 py-1.5 text-xs font-semibold text-white/85 disabled:opacity-50" style={{ borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)` }}>Let them keep it</button>
        </div>
      </div>
    </motion.div>)}</AnimatePresence>
    <AnimatePresence mode="wait">{said && <motion.p key={said.key} className={cn('text-center text-sm italic', muted)} style={SERIF}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>{said.line}</motion.p>}</AnimatePresence>
  </section>;
}

// ---------------------------------------------------------------------------
// Your cabinet: everything you kept.

export function Cabinet({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<Array<Trinket & { fromName: string }> | null>(null);
  useEffect(() => { void call<{ cabinet: Array<Trinket & { fromName: string }> }>('/cabinet').then((r) => setItems(r.cabinet)).catch(() => setItems([])); }, []);
  return <div className="min-h-full space-y-4 p-4 text-white" style={{ background: 'radial-gradient(120% 70% at 50% 0%, #3a2a1a, transparent 70%), linear-gradient(180deg, #1b1430, #0b0a12)' }}>
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sm text-white/80"><ArrowLeft size={16} /> The house</button>
    <div className="text-center">
      <div className="text-[10px] uppercase tracking-[0.35em]" style={{ color: GOLD }}>✦ Your cabinet ✦</div>
      <h2 className="text-2xl" style={SERIF}>Things they gave you</h2>
    </div>
    {items === null && <p className="text-center text-sm text-white/60"><Loader2 size={14} className="mr-1 inline animate-spin" />Opening the cabinet…</p>}
    {items?.length === 0 && <p className="text-center text-sm italic text-white/60" style={SERIF}>Empty for now. They leave things out when they feel like it.</p>}
    <ul className="grid grid-cols-2 gap-3">{items?.map((t) => <li key={t.id} className="rounded-2xl border p-3"
      style={{ background: 'rgba(8,6,12,0.7)', borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)` }}>
      <div className="text-base leading-snug" style={SERIF}>{shown(t)}</div>
      <div className="mt-2 text-[11px] text-white/55">from {t.fromName}{t.keptAt ? ` · ${new Date(t.keptAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}</div>
    </li>)}</ul>
  </div>;
}

// ---------------------------------------------------------------------------
// In a familiar's room: its hoard, and the box for giving it something.

export function Hoard({ items, name }: { items: Trinket[]; name: string }) {
  if (items.length === 0) return null;
  return <section className="space-y-2">
    <h3 className="text-[11px] font-semibold uppercase tracking-widest text-white/60">The hoard</h3>
    <div className="flex flex-wrap gap-2">{items.map((t) => <span key={t.id} title={t.kind === 'given' ? (t.fromActor === 'owner' ? 'from you' : 'a gift') : t.kind}
      className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs text-white/90"
      style={{ ...SERIF, borderColor: `color-mix(in srgb, ${GOLD} ${t.treasured ? 70 : 30}%, transparent)`, background: t.treasured ? 'rgba(217,180,108,0.14)' : 'rgba(0,0,0,0.25)' }}>
      {t.treasured && <Sparkle size={10} style={{ color: GOLD }} />}{shown(t)}{t.kind === 'given' && t.fromActor === 'owner' && <span className="text-white/50"> · from you</span>}
    </span>)}</div>
    <p className="text-[11px] text-white/45">Everything {name} has picked up, found, or been given. ✦ marks the things {name} will never let go of.</p>
  </section>;
}

export function GiveBox({ familiarId, onGiven }: { familiarId: string; onGiven: (r: { line: string; outcome: string; hoard: Trinket[]; familiar: unknown }) => void }) {
  const [open, setOpen] = useState(false);
  const [thing, setThing] = useState('');
  const [busy, setBusy] = useState(false);
  const give = async () => {
    if (!thing.trim()) return;
    setBusy(true);
    try {
      const r = await call<{ line: string; outcome: string; hoard: Trinket[]; familiar: unknown }>(`/${familiarId}/give`, post({ thing }));
      onGiven(r); setThing(''); setOpen(false);
    } catch { /* stays in the box to try again */ }
    finally { setBusy(false); }
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold text-white/85"
    style={{ borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, background: 'rgba(0,0,0,0.25)' }}><Gift size={14} /> Give something</button>;
  return <div className="mt-2 flex w-full max-w-sm gap-2">
    <input autoFocus className="min-w-0 flex-1 rounded-xl border border-white/25 bg-black/25 px-3 py-2 text-sm text-white outline-none" maxLength={160} value={thing}
      onChange={(e) => setThing(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void give(); }} placeholder="a gold button, a secret, a strawberry" />
    <button type="button" disabled={busy || !thing.trim()} onClick={() => void give()} className="rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50" style={{ background: GOLD, color: '#1a1206' }}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : 'Give'}</button>
  </div>;
}
