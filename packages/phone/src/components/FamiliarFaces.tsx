// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Faces for the Familiar House: the portrait and the moving loop, and the
// picker that finds them. A face can come from the phone, from anything
// painted or filmed in the Studio, or from a picture already in the house.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Clapperboard, Film, ImagePlus, Images, Loader2, Play, Trash2, X } from 'lucide-react';
import { apiFetch } from '../bytelight';
import { thumbSrc } from '../lib/thumb';
import { cn } from '../lib/utils';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };

/** What a face-holder needs to know about its familiar. */
export interface FaceOwner {
  id: string;
  name: string | null;
  portraitUrl: string | null;
  loopUrl: string | null;
  loopKind: 'video' | 'image' | null;
}

type Slot = 'portrait' | 'loop';
export type Source = { galleryFile: string } | { fileId: string };

/** One thing the picker can offer: where it lives, what it is, and how to show it small. */
interface Pickable {
  key: string;
  source: Source;
  kind: 'image' | 'video';
  thumb: string;
  full: string;
  createdAt: string;
  animated: boolean;
}

// ---------------------------------------------------------------------------
// The stage: the moving loop, playing behind them like a window into the room.

/**
 * Plays the loop silently, on repeat. When the phone asks for less motion it
 * holds still on the first frame with a play button, so it is still hers to
 * watch, just never forced. With no loop there is no stage at all.
 */
export function LoopStage({ owner, glow }: { owner: FaceOwner; glow: string }) {
  const still = useReducedMotion();
  const [playing, setPlaying] = useState(!still);
  const [broken, setBroken] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { setBroken(false); setPlaying(!still); }, [owner.loopUrl, still]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing) void v.play().catch(() => setPlaying(false));
    else v.pause();
  }, [playing, owner.loopUrl]);

  if (!owner.loopUrl || broken) return null;
  const fade = 'linear-gradient(180deg, transparent 55%, rgba(0,0,0,0.55) 100%)';
  return <div className="relative mx-4 mt-3 overflow-hidden rounded-3xl border shadow-2xl"
    style={{ aspectRatio: '4 / 3', borderColor: `color-mix(in srgb, ${GOLD} 45%, transparent)`, boxShadow: `0 0 40px color-mix(in srgb, ${glow} 25%, transparent)` }}>
    {owner.loopKind === 'video'
      ? <video ref={video} key={owner.loopUrl} src={owner.loopUrl} poster={owner.portraitUrl ?? undefined}
        className="h-full w-full object-cover" muted loop playsInline autoPlay={!still} preload={still ? 'metadata' : 'auto'}
        onError={() => setBroken(true)} aria-label={`${owner.name ?? 'The familiar'} at play`} />
      : <img src={still && !playing && owner.portraitUrl ? owner.portraitUrl : owner.loopUrl} alt={`${owner.name ?? 'The familiar'} at play`}
        className="h-full w-full object-cover" onError={() => setBroken(true)} draggable={false} />}
    <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: fade }} />
    {!playing && <button type="button" onClick={() => setPlaying(true)} aria-label="Play the loop"
      className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full border text-white backdrop-blur"
      style={{ background: 'rgba(0,0,0,0.45)', borderColor: `color-mix(in srgb, ${GOLD} 60%, transparent)` }}><Play size={22} /></button>}
  </div>;
}

// ---------------------------------------------------------------------------
// The Faces panel: where a portrait or a loop gets hung.

async function hang(owner: FaceOwner, slot: Slot, body: FormData | Source): Promise<unknown> {
  const init: RequestInit = body instanceof FormData
    ? { method: 'PUT', body }
    : { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const response = await apiFetch(`/api/familiars/${encodeURIComponent(owner.id)}/${slot}`, init);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || 'That did not hang. Try once more?');
  return (json as { familiar: unknown }).familiar;
}

/**
 * A phone photo can be 8 MB and 4000 pixels across; a portrait is drawn at
 * 180. Anything big is redrawn at 1400 pixels before it leaves the phone.
 * If the phone cannot redraw it, the original goes as it is.
 */
export async function portraitSized(file: File): Promise<Blob> {
  if (file.size < 1_500_000 || !('createImageBitmap' in window)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.9));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export function FacesPanel<T>({ owner, onHung }: { owner: FaceOwner; onHung: (f: T) => void }) {
  const [busy, setBusy] = useState<Slot | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<Slot | null>(null);
  const portraitInput = useRef<HTMLInputElement>(null);
  const loopInput = useRef<HTMLInputElement>(null);
  const who = owner.name ?? 'them';

  const run = async (slot: Slot, body: FormData | Source, done: string) => {
    setBusy(slot); setError(''); setNote('');
    try { onHung((await hang(owner, slot, body)) as T); setNote(done); }
    catch (e) { setError(e instanceof Error ? e.message : 'That did not hang.'); }
    finally { setBusy(null); }
  };

  const upload = async (slot: Slot, file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    const blob = slot === 'portrait' ? await portraitSized(file) : file;
    form.append('file', blob, file.name);
    await run(slot, form, slot === 'portrait' ? `A new portrait of ${who}.` : `${who.charAt(0).toUpperCase()}${who.slice(1)} is moving now.`);
  };

  const takeDown = async () => {
    setBusy('loop'); setError(''); setNote('');
    try {
      const response = await apiFetch(`/api/familiars/${encodeURIComponent(owner.id)}/loop`, { method: 'DELETE' });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'The loop stayed up.');
      onHung((json as { familiar: T }).familiar); setNote('The loop is down. The portrait shows again.');
    } catch (e) { setError(e instanceof Error ? e.message : 'The loop stayed up.'); }
    finally { setBusy(null); }
  };

  const pill = 'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold text-white/90 transition active:scale-95 disabled:opacity-50';
  const pillStyle: CSSProperties = { borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)`, background: 'rgba(0,0,0,0.3)' };

  return <div className="mx-4 mt-3 space-y-4 rounded-2xl border p-4" style={{ background: 'rgba(0,0,0,0.45)', borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)` }}>
    <section className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border" style={{ borderColor: GOLD }}>
          {owner.portraitUrl ? <img src={owner.portraitUrl} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-white/10" />}
        </div>
        <div>
          <div className="text-sm font-semibold" style={SERIF}>The portrait</div>
          <div className="text-[11px] text-white/60">The face on the card, and the one you boop.</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={pill} style={pillStyle} disabled={!!busy} onClick={() => portraitInput.current?.click()}>
          {busy === 'portrait' ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} From the phone</button>
        <button type="button" className={pill} style={pillStyle} disabled={!!busy} onClick={() => setPicking('portrait')}><Images size={14} /> Studio &amp; house</button>
      </div>
      <input ref={portraitInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
        onChange={(e) => { void upload('portrait', e.target.files?.[0]); e.target.value = ''; }} />
    </section>

    <section className="space-y-2 border-t pt-4" style={{ borderColor: `color-mix(in srgb, ${GOLD} 20%, transparent)` }}>
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border text-white/80" style={{ borderColor: GOLD }}><Film size={18} /></div>
        <div>
          <div className="text-sm font-semibold" style={SERIF}>Watching them play</div>
          <div className="text-[11px] text-white/60">A short clip or moving picture that loops silently at the top of the room. mp4, webm, gif or webp, up to 40 MB.</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={pill} style={pillStyle} disabled={!!busy} onClick={() => loopInput.current?.click()}>
          {busy === 'loop' ? <Loader2 size={14} className="animate-spin" /> : <Clapperboard size={14} />} From the phone</button>
        <button type="button" className={pill} style={pillStyle} disabled={!!busy} onClick={() => setPicking('loop')}><Images size={14} /> Studio &amp; house</button>
      </div>
      {owner.loopUrl && <button type="button" className={cn(pill, 'w-full')} style={pillStyle} disabled={!!busy} onClick={() => void takeDown()}><Trash2 size={14} /> Take the loop down</button>}
      <input ref={loopInput} type="file" accept="video/mp4,video/webm,image/gif,image/webp" className="hidden"
        onChange={(e) => { void upload('loop', e.target.files?.[0]); e.target.value = ''; }} />
    </section>

    {note && <p className="text-center text-xs italic text-white/80" style={SERIF}>{note}</p>}
    {error && <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm" role="alert">{error}</div>}

    <AnimatePresence>{picking && <PictureSheet slot={picking} onClose={() => setPicking(null)}
      onPick={(p) => { const slot = picking; setPicking(null); void run(slot, p.source, slot === 'portrait' ? `A new portrait of ${who}.` : `${who.charAt(0).toUpperCase()}${who.slice(1)} is moving now.`); }} />}</AnimatePresence>
  </div>;
}

// ---------------------------------------------------------------------------
// The picker: our own. The Studio first (that's where faces get painted and
// clips get filmed), then everything else in the house.

const PAGE = 36;
let studioShelf: Pickable[] | null = null;
let houseShelf: Pickable[] | null = null;

async function readStudio(): Promise<Pickable[]> {
  if (studioShelf) return studioShelf;
  const response = await apiFetch('/api/studio/gallery');
  if (!response.ok) throw new Error('The Studio did not answer.');
  const answer = await response.json() as { items?: Array<{ filename: string; url: string; mediaType: 'image' | 'video'; createdAt: string }> } | Array<{ filename: string; url: string; mediaType: 'image' | 'video'; createdAt: string }>;
  const items = Array.isArray(answer) ? answer : answer.items ?? [];
  studioShelf = items.map((g) => ({
    key: `s:${g.filename}`, source: { galleryFile: g.filename }, kind: g.mediaType,
    thumb: g.mediaType === 'video' ? g.url : thumbSrc(g.url, 256), full: g.url, createdAt: g.createdAt,
    // a webp can be still or moving and the name won't say which, so only clips and gifs are offered as loops
    animated: g.mediaType === 'video' || /\.gif$/i.test(g.filename),
  }));
  return studioShelf;
}

async function readHouse(): Promise<Pickable[]> {
  if (houseShelf) return houseShelf;
  const response = await apiFetch('/api/files/list');
  if (!response.ok) throw new Error('The house pictures did not answer.');
  const answer = await response.json() as { files?: Array<{ fileId: string; mimeType: string; contentType: string; createdAt: string }> };
  houseShelf = (answer.files ?? [])
    .filter((f) => f.mimeType.startsWith('image/'))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((f) => ({
      key: `h:${f.fileId}`, source: { fileId: f.fileId }, kind: 'image' as const,
      thumb: thumbSrc(`/api/files/${f.fileId}`, 256), full: `/api/files/${f.fileId}`, createdAt: f.createdAt,
      animated: f.mimeType === 'image/gif',
    }));
  return houseShelf;
}

/** What each slot can take: a portrait is a still picture, a loop is something that moves. */
function fits(slot: Slot, p: Pickable): boolean {
  if (slot === 'portrait') return p.kind === 'image' && !/\.gif$|image\/gif/i.test(p.full);
  return p.animated;
}

export function PictureSheet({ slot, onPick, onClose, title }: { slot: Slot; onPick: (p: { source: Source; full: string }) => void; onClose: () => void; title?: string }) {
  const [shelf, setShelf] = useState<'studio' | 'house'>('studio');
  const [items, setItems] = useState<Pickable[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState('');
  const still = useReducedMotion();

  useEffect(() => {
    let live = true;
    setItems(null); setShown(PAGE); setError('');
    (shelf === 'studio' ? readStudio() : readHouse())
      .then((list) => { if (live) setItems(list); })
      .catch((e) => { if (live) { setItems([]); setError(e instanceof Error ? e.message : 'Nothing answered.'); } });
    return () => { live = false; };
  }, [shelf]);

  const fitting = useMemo(() => (items ?? []).filter((p) => fits(slot, p)), [items, slot]);
  const empty = slot === 'loop'
    ? (shelf === 'studio' ? 'Nothing moving in the Studio yet. Anything you animate there will show up here.' : 'No gifs or moving pictures in the house yet.')
    : (shelf === 'studio' ? 'Nothing painted in the Studio yet.' : 'No pictures in the house yet.');

  return <motion.div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60" onClick={onClose}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
    <motion.div className="max-h-[82vh] overflow-hidden rounded-t-3xl border-t text-white" onClick={(e) => e.stopPropagation()}
      style={{ background: 'linear-gradient(180deg, #17121f, #0b0a10)', borderColor: `color-mix(in srgb, ${GOLD} 55%, transparent)` }}
      initial={still ? false : { y: 40 }} animate={{ y: 0 }} exit={still ? undefined : { y: 40 }}>
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <div className="text-[10px] uppercase tracking-[0.35em]" style={{ color: GOLD }}>✦ {slot === 'portrait' ? 'A new face' : 'Something that moves'} ✦</div>
          <div className="text-lg" style={SERIF}>{title ?? (slot === 'portrait' ? 'Pick a portrait' : 'Pick a loop')}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-white/70"><X size={18} /></button>
      </div>
      <div className="mx-4 mb-3 grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: 'rgba(255,255,255,0.06)' }}>
        {(['studio', 'house'] as const).map((s) => <button key={s} type="button" onClick={() => setShelf(s)}
          className="rounded-lg py-1.5 text-xs font-semibold transition"
          style={shelf === s ? { background: GOLD, color: '#1a1206' } : { color: 'rgba(255,255,255,0.75)' }}>{s === 'studio' ? 'The Studio' : 'House pictures'}</button>)}
      </div>
      <div className="max-h-[60vh] overflow-y-auto px-4 pb-6">
        {items === null && <p className="py-8 text-center text-sm text-white/60"><Loader2 size={16} className="mr-2 inline animate-spin" />Looking…</p>}
        {error && <p className="py-4 text-center text-sm text-red-300">{error}</p>}
        {items !== null && !error && fitting.length === 0 && <p className="py-8 text-center text-sm text-white/60" style={SERIF}>{empty}</p>}
        <div className="grid grid-cols-3 gap-2">
          {fitting.slice(0, shown).map((p) => <button key={p.key} type="button" onClick={() => onPick(p)}
            className="relative overflow-hidden rounded-xl border transition active:scale-95" style={{ borderColor: `color-mix(in srgb, ${GOLD} 25%, transparent)` }}>
            {p.kind === 'video'
              ? <video src={`${p.full}#t=0.1`} muted playsInline preload="metadata" className="aspect-square w-full object-cover" />
              : <img src={p.thumb} alt="" loading="lazy" className="aspect-square w-full object-cover" />}
            {p.kind === 'video' && <span className="absolute bottom-1 right-1 rounded-full bg-black/60 p-1"><Film size={11} /></span>}
          </button>)}
        </div>
        {fitting.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)}
          className="mt-3 w-full rounded-xl border py-2 text-xs font-semibold text-white/80" style={{ borderColor: `color-mix(in srgb, ${GOLD} 35%, transparent)` }}>Show more</button>}
      </div>
    </motion.div>
  </motion.div>;
}
