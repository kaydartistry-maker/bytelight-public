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

/** The ref ceiling for one model/mode, read from its OpenArt form (free). */
export function useOpenArtRefLimit(modelId: string | null, mode: string | null) {
  const [limit, setLimit] = useState<{ maxRefs: number; startFrameOnly: boolean } | null>(null);
  useEffect(() => {
    setLimit(null);
    if (!modelId || !mode || mode.startsWith('text2')) return;
    let alive = true;
    apiFetch(`/api/studio/openart/limits?model=${encodeURIComponent(modelId)}&mode=${encodeURIComponent(mode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d && typeof d.maxRefs === 'number') setLimit({ maxRefs: d.maxRefs, startFrameOnly: !!d.startFrameOnly }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [modelId, mode]);
  return limit;
}

/** A video tile's src that shows a real first frame on Android WebView
 *  (preload=metadata alone often paints black). */
export function videoPosterSrc(src: string): string {
  return src.includes('#') ? src : `${src}#t=0.1`;
}
