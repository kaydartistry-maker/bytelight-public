// OpenArt live catalog on the phone: types, the fetch hook, and the small
// pure rules the model sheet and the Generate button share with the house
// (which mode a render runs in, what it costs).
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../bytelight';
import { OPENART_MODELS } from './constants';

export type OpenArtMedia = 'image' | 'video';

export interface CatalogMode { media: OpenArtMedia; mode: string; credits: number; affordable: boolean }
export interface CatalogModel {
  id: string;
  name: string;
  description: string;
  longDescription?: string;
  media: OpenArtMedia[];
  modes: CatalogMode[];
}
export interface OpenArtCatalog {
  balance: number | null;
  plan: string | null;
  models: CatalogModel[];
  stale: boolean;
  /** The house has no OpenArt sign-in; renders will fail until it's done. */
  signedOut?: boolean;
  fetchedAt: number;
  upgradeUrl?: string;
  error?: string;
}

/** The picker's value: media + model id ("video:kling-3-omni"), since one
 *  OpenArt model can make both pictures and clips. */
export function openartKey(media: OpenArtMedia, id: string): string {
  return `${media}:${id}`;
}

/** Read a saved picker value. Accepts the new "media:id" form and the July
 *  keys (e.g. "seedream-4-5", "kling-3-omni-video"). */
export function parseOpenArtKey(key: string | null | undefined): { media: OpenArtMedia; id: string } | null {
  if (!key) return null;
  const m = /^(image|video):(.+)$/.exec(key);
  if (m) return { media: m[1] as OpenArtMedia, id: m[2] };
  const legacy = OPENART_MODELS.find((x) => x.key === key);
  return legacy ? { media: legacy.media, id: legacy.id } : null;
}

/** Ids that were already in the July list; everything else gets NEW. */
const OLD_IDS = new Set(OPENART_MODELS.map((m) => m.id));
export function isNewModel(id: string): boolean {
  return !OLD_IDS.has(id);
}

export function modesFor(model: CatalogModel, media: OpenArtMedia): CatalogMode[] {
  return model.modes.filter((m) => m.media === media);
}

/** Same rule the house uses (backend openart-catalog pickOpenArtMode). */
export function pickMode(model: CatalogModel, media: OpenArtMedia, hasRefs: boolean, wanted?: string): CatalogMode | null {
  const list = modesFor(model, media);
  const has = (mode: string) => list.find((m) => m.mode === mode) ?? null;
  if (wanted && has(wanted) && (hasRefs || wanted.startsWith('text2'))) return has(wanted);
  if (media === 'image') return (hasRefs && has('image2image')) || has('text2image') || (hasRefs ? has('image2image') : null);
  if (!hasRefs) return has('text2video');
  return has('element2video') || has('image2video') || has('text2video');
}

/** Price with no pictures, and with our pictures when that differs. */
export function priceLine(model: CatalogModel, media: OpenArtMedia): { base: number | null; withRefs: number | null } {
  const base = pickMode(model, media, false)?.credits ?? null;
  const refs = pickMode(model, media, true);
  const withRefs = refs && refs.mode !== 'text2image' && refs.mode !== 'text2video' ? refs.credits : null;
  return { base: base ?? withRefs, withRefs: base !== null && withRefs !== null && withRefs !== base ? withRefs : null };
}

export function usesFaces(model: CatalogModel, media: OpenArtMedia): boolean {
  return modesFor(model, media).some((m) => m.mode === 'image2image' || m.mode === 'element2video' || m.mode === 'image2video');
}

export function canAnimate(model: CatalogModel): boolean {
  return model.modes.some((m) => m.media === 'video' && m.mode === 'image2video');
}

export function hasSound(model: CatalogModel): boolean {
  return /\b(sound|audio|soundtrack|dialogue|lip-?sync)\b/i.test(`${model.longDescription ?? ''} ${model.description}`);
}

export type SheetOrder = 'favorites' | 'az';

/** The owner's stars pinned first, then everything else, both in OpenArt's own
 *  catalog order. A–Z is an optional second order. Price never orders the
 *  list: models are picked by taste, not cost. */
export function orderModels(models: CatalogModel[], favorites: string[], order: SheetOrder = 'favorites'): CatalogModel[] {
  const fav = new Set(favorites);
  const base = order === 'az' ? [...models].sort((a, b) => a.name.localeCompare(b.name)) : models;
  return [...base.filter((m) => fav.has(m.id)), ...base.filter((m) => !fav.has(m.id))];
}

/** The model Animate this starts on: the owner's favorite video model that can start
 *  from a picture, else the first such model in OpenArt's order. Price is not
 *  the rule. Affordable models are preferred. */
export function pickAnimateModel(models: CatalogModel[], favorites: string[]): CatalogModel | null {
  const able = models.filter(canAnimate);
  const affordable = able.filter((m) => m.modes.some((x) => x.media === 'video' && x.mode === 'image2video' && x.affordable));
  const pool = affordable.length ? affordable : able;
  const fav = new Set(favorites);
  return pool.find((m) => fav.has(m.id)) ?? pool[0] ?? null;
}

export function useOpenArtCatalog(enabled: boolean) {
  const [catalog, setCatalog] = useState<OpenArtCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [favorites, setFavoritesState] = useState<string[]>([]);
  // Stars stay inert until the house's saved list has arrived, so a tap can
  // never overwrite the saved stars with a one-item list.
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);
  const dirty = useRef(false);

  const load = useCallback(async (refresh = false): Promise<OpenArtCatalog | null> => {
    setLoading(true);
    try {
      const r = await apiFetch(`/api/studio/openart/catalog${refresh ? '?refresh=1' : ''}`);
      if (!r.ok) return null;
      const data = await r.json() as OpenArtCatalog;
      setCatalog(data);
      return data;
    } catch { return null; /* keep what we had */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
    if (favoritesLoaded) return;
    apiFetch('/api/studio/openart/favorites')
      .then((r) => {
        if (!r.ok) throw new Error(`favorites ${r.status}`);
        return r.json();
      })
      .then((d: { favorites?: string[] }) => {
        setFavoritesState(Array.isArray(d.favorites) ? d.favorites : []);
        setFavoritesLoaded(true);
      })
      .catch(() => { /* stay unloaded: stars stay inert rather than wipe the saved list */ });
  }, [enabled, load, favoritesLoaded]);

  const toggleFavorite = useCallback((id: string) => {
    if (!favoritesLoaded) return;
    dirty.current = true;
    setFavoritesState((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }, [favoritesLoaded]);

  // Save after the state settles (one PUT per change, in order), never from
  // inside the state updater.
  useEffect(() => {
    if (!favoritesLoaded || !dirty.current) return;
    dirty.current = false;
    void apiFetch('/api/studio/openart/favorites', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorites }),
    }).catch(() => {});
  }, [favorites, favoritesLoaded]);

  return { catalog, loading, reload: load, favorites, favoritesLoaded, toggleFavorite };
}

export interface OpenArtForm { maxRefs: number; startFrameOnly: boolean; clip: ClipChoices | null }

/** What one model/mode takes, read from its OpenArt form (free): the ref
 *  ceiling, and a clip's lengths and qualities. */
export function useOpenArtForm(modelId: string | null, mode: string | null): { form: OpenArtForm | null; reading: boolean } {
  // Pictures from words alone have nothing to read.
  const key = modelId && mode && mode !== 'text2image' ? `model=${encodeURIComponent(modelId)}&mode=${encodeURIComponent(mode)}` : null;
  const [answer, setAnswer] = useState<{ key: string; form: OpenArtForm | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    apiFetch(`/api/studio/openart/limits?${key}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive) setAnswer({ key, form: d && typeof d.maxRefs === 'number' ? { maxRefs: d.maxRefs, startFrameOnly: !!d.startFrameOnly, clip: d.clip ?? null } : null });
      })
      .catch(() => { if (alive) setAnswer({ key, form: null }); });
    return () => { alive = false; };
  }, [key]);
  const mine = key && answer?.key === key ? answer : null;
  return { form: mine?.form ?? null, reading: !!key && !mine };
}

export interface ClipPrice { credits: number | null; balance: number | null; affordable: boolean | null; refused?: boolean }

/** OpenArt's price for a clip at the length and quality picked (free). Waits
 *  a beat, so a slide along the lengths asks once. */
export function useClipPrice(query: string | null): { price: ClipPrice | null; asking: boolean } {
  const [answer, setAnswer] = useState<{ query: string; price: ClipPrice | null } | null>(null);
  useEffect(() => {
    if (!query) return;
    let alive = true;
    const t = window.setTimeout(() => {
      apiFetch(`/api/studio/openart/price?${query}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (alive) setAnswer({ query, price: d && (typeof d.credits === 'number' || d.refused === true) ? d as ClipPrice : null }); })
        .catch(() => { if (alive) setAnswer({ query, price: null }); });
    }, 400);
    return () => { alive = false; window.clearTimeout(t); };
  }, [query]);
  const mine = query && answer?.query === query ? answer : null;
  return { price: mine?.price ?? null, asking: !!query && !mine };
}

/** A video tile's src that shows a real first frame on Android WebView
 *  (preload=metadata alone often paints black). */
export function videoPosterSrc(src: string): string {
  return src.includes('#') ? src : `${src}#t=0.1`;
}

/** What one model offers for a clip, from its own OpenArt form (the house's
 *  /studio/openart/limits). An empty list: it has no such setting. */
export interface ClipChoices {
  seconds: number[];
  usualSeconds: number | null;
  qualities: string[];
  usualQuality: string | null;
}
/** A clip's length and quality. Null: not picked, or not offered. */
export interface ClipPick { seconds: number | null; quality: string | null }
export const NO_CLIP_PICK: ClipPick = { seconds: null, quality: null };

/** What will really be sent for what she picked. Her pick stands wherever the
 *  model offers it. Another model may not: then the nearest length it has, and
 *  its own usual quality. With nothing picked, the model's usual, said out loud. */
export function settleClip(offers: ClipChoices, picked: ClipPick): ClipPick {
  const { seconds, qualities } = offers;
  const wish = picked.seconds;
  const length = !seconds.length ? null
    : wish === null ? offers.usualSeconds ?? seconds[0]
      : seconds.reduce((best, s) => (Math.abs(s - wish) < Math.abs(best - wish) ? s : best));
  const same = picked.quality === null ? undefined : qualities.find((q) => q.toLowerCase() === picked.quality!.toLowerCase());
  return { seconds: length, quality: same ?? offers.usualQuality ?? qualities[0] ?? null };
}

/** OpenArt's word for a quality, readable: "480P" is 480p, Kling's "std" Standard. */
export function qualityName(quality: string): string {
  const known: Record<string, string> = { std: 'Standard', pro: 'Pro', hd: 'HD', fhd: 'Full HD', qhd: '2K', uhd: '4K', '2k': '2K', '4k': '4K' };
  return known[quality.toLowerCase()] ?? quality.replace(/^(\d+)P$/, '$1p');
}

/** Said in place of a price when OpenArt won't make this length and quality together. */
export function refusedClip(name: string, pick: ClipPick): string {
  const what = [pick.seconds === null ? '' : `${pick.seconds} second${pick.seconds === 1 ? '' : 's'}`, pick.quality === null ? '' : qualityName(pick.quality)].filter(Boolean).join(' at ');
  return `${name} can't make ${what || 'this'} here. Pick another ${pick.quality === null ? 'length' : 'quality'}.`;
}

/** The question for OpenArt's own price at exactly these settings. */
export function clipPriceQuery(model: string, mode: string, pick: ClipPick): string {
  const ask = new URLSearchParams({ model, mode });
  if (pick.seconds !== null) ask.set('seconds', String(pick.seconds));
  if (pick.quality !== null) ask.set('quality', pick.quality);
  return ask.toString();
}

/** Are these the settings the catalog's own list price is for? */
export function isUsualClip(offers: ClipChoices, pick: ClipPick): boolean {
  return (pick.seconds === null || pick.seconds === offers.usualSeconds) && (pick.quality === null || pick.quality === offers.usualQuality);
}
