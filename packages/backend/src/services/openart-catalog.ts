/**
 * OpenArt live catalog.
 *
 * The Studio's OpenArt menu used to be a list of 14 models typed by hand in
 * July. This reads OpenArt's own model list (openart_model_list) and the
 * account (openart_account_get), normalizes them for the phone, and keeps the
 * answer for ten minutes. If OpenArt can't be reached, the old hand-typed
 * list comes back marked stale so the picker never goes empty.
 *
 * Mode choice for a generation also reads from here: when the catalog knows a
 * model, its real modes decide text/image/element; the old hint sets in
 * image-gen.ts only cover the case where the catalog is unavailable.
 */

export type OpenArtMedia = 'image' | 'video';

/** Modes the Studio knows how to fill. Anything else (e.g. Smart Shot's
 *  shot-plan modes) is left out of the picker. */
export const SUPPORTED_OPENART_MODES = new Set([
  'text2image', 'image2image', 'text2video', 'image2video', 'element2video',
]);

export interface CatalogMode {
  media: OpenArtMedia;
  mode: string;
  credits: number;
  affordable: boolean;
}

export interface CatalogModel {
  id: string;
  name: string;
  description: string;
  /** Full OpenArt description, for the long-press / detail line. */
  longDescription: string;
  media: OpenArtMedia[];
  modes: CatalogMode[];
}

export interface OpenArtCatalog {
  balance: number | null;
  plan: string | null;
  models: CatalogModel[];
  /** True when this is the hand-typed fallback, not OpenArt's live answer. */
  stale: boolean;
  /** True when the house has no OpenArt sign-in at all (not a hiccup). */
  signedOut?: boolean;
  fetchedAt: number;
  upgradeUrl?: string;
  error?: string;
}

/** The July hand-typed list (phone constants.ts), kept as the fallback.
 *  Prices are the list prices typed then; they may have drifted. */
export const STATIC_OPENART_MODELS: Array<{ id: string; name: string; media: OpenArtMedia; credits: number; desc: string }> = [
  { id: 'nano-banana-2-lite', name: 'Nano Banana 2 Lite', media: 'image', credits: 15, desc: 'Fast 1K' },
  { id: 'nano-banana-2', name: 'Nano Banana 2', media: 'image', credits: 20, desc: '4K' },
  { id: 'nano-banana-pro', name: 'Nano Banana Pro', media: 'image', credits: 40, desc: 'Best 4K' },
  { id: 'gpt-image-2', name: 'GPT Image 2', media: 'image', credits: 40, desc: 'Hyperreal' },
  { id: 'byte-plus-seedream-4-5', name: 'Seedream 4.5', media: 'image', credits: 15, desc: 'Anime/2D' },
  { id: 'byte-plus-seedream-5-lite', name: 'Seedream 5 Lite', media: 'image', credits: 15, desc: 'Anime/2D' },
  { id: 'kling-3-omni', name: 'Kling 3 Omni', media: 'image', credits: 10, desc: 'Cheapest' },
  { id: 'pixverseV6', name: 'PixVerse V6', media: 'video', credits: 50, desc: 'Budget video' },
  { id: 'wan2-7', name: 'Wan 2.7', media: 'video', credits: 125, desc: 'Cinematic video' },
  { id: 'kling-3-omni', name: 'Kling 3 Omni', media: 'video', credits: 175, desc: 'Video + sound' },
  { id: 'byte-plus-seedance-2-mini', name: 'Seedance 2.0 Mini', media: 'video', credits: 200, desc: 'Video + audio' },
  { id: 'gemini-omni-flash', name: 'Gemini Omni Flash', media: 'video', credits: 250, desc: 'Video' },
  { id: 'byte-plus-seedance-2-fast', name: 'Seedance 2.0 Fast', media: 'video', credits: 350, desc: 'Video + audio' },
  { id: 'byte-plus-seedance-2', name: 'Seedance 2.0', media: 'video', credits: 400, desc: 'Best video + audio' },
  { id: 'grok-imagine-1-5', name: 'Grok Imagine 1.5', media: 'video', credits: 405, desc: 'Picture to video' },
];

/** One short line out of OpenArt's long model description: the part after
 *  the "Name —" lead-in, up to the first clause break, capped. */
export function shortDescription(name: string, description: string): string {
  let text = String(description || '').trim();
  const dash = text.indexOf(' — ');
  if (dash >= 0 && dash < 80) text = text.slice(dash + 3);
  else if (name && text.startsWith(name)) text = text.slice(name.length).replace(/^[\s:,-]+/, '');
  const cut = text.search(/[;:.](\s|$)/);
  if (cut > 0) text = text.slice(0, cut);
  text = text.trim();
  if (text.length > 90) text = `${text.slice(0, 87).replace(/[\s,]+\S*$/, '')}…`;
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

interface RawMode { mode?: unknown; description?: unknown; totalCredits?: unknown; affordable?: unknown }
interface RawModel { id?: unknown; displayName?: unknown; description?: unknown; modes?: unknown }

/** Turn openart_model_list + openart_account_get answers into the phone's shape. */
export function normalizeOpenArtCatalog(
  list: unknown,
  account: unknown,
  now = Date.now(),
): OpenArtCatalog {
  const l = (list ?? {}) as { balance?: unknown; models?: unknown; upgradeUrl?: unknown };
  const a = (account ?? {}) as { plan?: unknown; credits?: unknown };
  const models: CatalogModel[] = [];
  for (const raw of Array.isArray(l.models) ? (l.models as RawModel[]) : []) {
    if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
    const name = typeof raw.displayName === 'string' && raw.displayName ? raw.displayName : raw.id;
    const longDescription = typeof raw.description === 'string' ? raw.description : '';
    const modes: CatalogMode[] = [];
    const byMedia = (raw.modes && typeof raw.modes === 'object') ? raw.modes as Record<string, unknown> : {};
    for (const media of ['image', 'video'] as const) {
      const list = byMedia[media];
      if (!Array.isArray(list)) continue;
      for (const m of list as RawMode[]) {
        if (!m || typeof m.mode !== 'string' || !SUPPORTED_OPENART_MODES.has(m.mode)) continue;
        const credits = Number(m.totalCredits);
        modes.push({
          media,
          mode: m.mode,
          credits: Number.isFinite(credits) ? credits : 0,
          affordable: m.affordable !== false,
        });
      }
    }
    if (!modes.length) continue;
    const media = [...new Set(modes.map((m) => m.media))];
    models.push({ id: raw.id, name, description: shortDescription(name, longDescription), longDescription, media, modes });
  }
  const balanceRaw = Number(a.credits ?? l.balance);
  return {
    balance: Number.isFinite(balanceRaw) ? balanceRaw : null,
    plan: typeof a.plan === 'string' && a.plan ? a.plan : null,
    models,
    stale: false,
    fetchedAt: now,
    upgradeUrl: typeof l.upgradeUrl === 'string' ? l.upgradeUrl : undefined,
  };
}

/** The hand-typed list in the same shape, marked stale. Mode prices are the
 *  one typed price for every mode of that media (all we ever knew). */
export function staticOpenArtCatalog(error?: string, now = Date.now()): OpenArtCatalog {
  const byId = new Map<string, CatalogModel>();
  for (const s of STATIC_OPENART_MODELS) {
    const entry = byId.get(s.id) ?? {
      id: s.id, name: s.name, description: s.desc, longDescription: s.desc, media: [], modes: [],
    };
    if (!entry.media.includes(s.media)) entry.media.push(s.media);
    const modeNames = s.media === 'image'
      ? ['text2image', 'image2image']
      : s.id === 'grok-imagine-1-5'
        ? ['text2video', 'image2video']
        : s.id === 'pixverseV6'
          ? ['text2video', 'image2video']
          : ['text2video', 'image2video', 'element2video'];
    for (const mode of modeNames) entry.modes.push({ media: s.media, mode, credits: s.credits, affordable: true });
    byId.set(s.id, entry);
  }
  return {
    balance: null, plan: null, models: [...byId.values()], stale: true, fetchedAt: now,
    ...(error ? { error } : {}),
    ...(error && isSignedOutError(error) ? { signedOut: true } : {}),
  };
}

export type OpenArtToolCaller = (name: string, args: Record<string, unknown>) => Promise<string>;

/** Tool replies mix a JSON payload with prose; dig the JSON out. */
export function parseToolJson(text: string): Record<string, unknown> | null {
  try { return JSON.parse(text); } catch { /* fall through */ }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { return JSON.parse(t); } catch { /* keep looking */ }
  }
  return null;
}

type FormProps = Record<string, Record<string, unknown>>;

/** What one model offers for a clip, read from its own form. An empty list
 *  means that model has no such setting. `usual…` is OpenArt's default. */
export interface ClipChoices {
  seconds: number[];
  usualSeconds: number | null;
  qualities: string[];
  usualQuality: string | null;
}

/** Whole seconds a duration field takes: a range, a list, or a mix of both
 *  (Veo: 4, 6 or 8). Anything under 1 is a code like "auto", not a length. */
function clipSeconds(field: Record<string, unknown>): number[] {
  const found = new Set<number>();
  const add = (v: unknown) => { if (typeof v === 'number' && Number.isInteger(v) && v >= 1) found.add(v); };
  const visit = (node: Record<string, unknown>) => {
    if ('const' in node) { add(node.const); return; }
    if (Array.isArray(node.enum)) { node.enum.forEach(add); return; }
    const min = Number(node.minimum), max = Number(node.maximum);
    // Ten minutes is far past any model; a form with no real ceiling is skipped.
    if (node.minimum !== undefined && node.maximum !== undefined && max <= 600) {
      for (let s = Math.max(1, Math.ceil(min)); s <= max; s++) found.add(s);
    }
    for (const branch of ((node.anyOf ?? node.oneOf) ?? []) as Array<Record<string, unknown>>) visit(branch);
  };
  visit(field);
  return [...found].sort((a, b) => a - b);
}

export function readClipChoices(props: FormProps): ClipChoices {
  const seconds = props.duration ? clipSeconds(props.duration) : [];
  const quality = props.resolution ?? {};
  const qualities = Array.isArray(quality.enum) ? quality.enum.filter((q): q is string => typeof q === 'string') : [];
  const usualSeconds = props.duration?.default;
  return {
    seconds,
    usualSeconds: typeof usualSeconds === 'number' && seconds.includes(usualSeconds) ? usualSeconds : null,
    qualities,
    usualQuality: typeof quality.default === 'string' && qualities.includes(quality.default) ? quality.default : null,
  };
}

/** The form fields for the length and quality she picked. Something this
 *  model doesn't offer is refused before anything is spent, never swapped
 *  for another length or quality without a word. */
export function clipParams(
  props: FormProps,
  picked: { seconds?: number; quality?: string },
  name: string,
): { params: Record<string, unknown> } | { error: string } {
  const offers = readClipChoices(props);
  const params: Record<string, unknown> = {};
  if (picked.seconds !== undefined) {
    if (!offers.seconds.includes(picked.seconds)) return { error: `${name} doesn't make clips of ${picked.seconds} seconds here. Pick another length.` };
    params.duration = picked.seconds;
  }
  if (picked.quality !== undefined) {
    if (!offers.qualities.includes(picked.quality)) return { error: `${name} doesn't offer ${picked.quality} here. Pick another quality.` };
    params.resolution = picked.quality;
  }
  return { params };
}

/** `refused`: OpenArt answered that it won't make that length and quality together. */
export interface ClipPrice { credits: number | null; balance: number | null; affordable: boolean | null; refused?: boolean }

/** A form can list a quality its usual tier can't make (Veo's 4k isn't in
 *  "lite"). OpenArt only says so when asked the price, in these words. A
 *  house that can't reach OpenArt says something else, and is no refusal. */
export function isPriceRefusal(text: string): boolean {
  return /can.t be priced|could not price/i.test(text);
}

/** How long to wait for a clip OpenArt has been paid to make: 15 minutes up
 *  to 10 seconds of clip, then half a minute more for each second past that. */
export function clipWaitMs(seconds: unknown): number {
  const length = typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 0;
  return 900_000 + Math.max(0, length - 10) * 30_000;
}

/** openart_model_cost's answer for one model at exact settings. */
export function readClipPrice(answer: Record<string, unknown> | null, model: string, mode: string): ClipPrice {
  const items = Array.isArray(answer?.items) ? answer.items as Array<Record<string, unknown>> : [];
  const item = items.find((i) => i?.model === model && i?.mode === mode);
  return {
    credits: typeof item?.totalCredits === 'number' ? item.totalCredits : null,
    balance: typeof answer?.balance === 'number' ? answer.balance : null,
    affordable: typeof item?.affordable === 'boolean' ? item.affordable : null,
  };
}

/** The login errors image-gen raises when OpenArt has never been signed in
 *  on this house (or the refresh token died), as opposed to a passing hiccup. */
export function isSignedOutError(message: string): boolean {
  return /not logged in|token refresh failed/i.test(message);
}

export const CATALOG_TTL_MS = 10 * 60 * 1000;

let cached: OpenArtCatalog | null = null;
let inflight: Promise<OpenArtCatalog> | null = null;

/** Live catalog, cached ten minutes. Never throws: a failure returns the
 *  last good live answer if there is one, else the static list (stale). */
export async function getOpenArtCatalog(
  call: OpenArtToolCaller,
  opts: { force?: boolean; now?: () => number } = {},
): Promise<OpenArtCatalog> {
  const now = opts.now ?? Date.now;
  if (!opts.force && cached && !cached.stale && now() - cached.fetchedAt < CATALOG_TTL_MS) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const listText = await call('openart_model_list', {});
      const list = parseToolJson(listText);
      if (!list || !Array.isArray(list.models)) throw new Error('OpenArt model list was unreadable.');
      let account: Record<string, unknown> | null = null;
      try { account = parseToolJson(await call('openart_account_get', {})); } catch { /* balance from the list is enough */ }
      const fresh = normalizeOpenArtCatalog(list, account, now());
      if (!fresh.models.length) throw new Error('OpenArt returned no models.');
      cached = fresh;
      return fresh;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (cached && !cached.stale) return { ...cached, error: message };
      return staticOpenArtCatalog(message, now());
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** The cached catalog without a network call (null when none). */
export function peekOpenArtCatalog(): OpenArtCatalog | null {
  return cached;
}

/** Test hook. */
export function resetOpenArtCatalogCache(): void {
  cached = null;
  inflight = null;
}

/** Modes a model offers for one media, per the catalog (null when unknown). */
export function catalogModes(catalog: OpenArtCatalog | null, model: string, media: OpenArtMedia): Set<string> | null {
  if (!catalog || catalog.stale) return null;
  const entry = catalog.models.find((m) => m.id === model);
  if (!entry) return null;
  return new Set(entry.modes.filter((m) => m.media === media).map((m) => m.mode));
}

/** Pick the generation mode from what the model really offers.
 *  `wanted` is an explicit ask (e.g. Animate this = image2video); it wins when
 *  the model has it. Returns null when nothing fits (no refs on an
 *  image-to-video-only model). */
export function pickOpenArtMode(
  available: Set<string>,
  media: OpenArtMedia,
  hasRefs: boolean,
  wanted?: string,
): string | null {
  if (wanted && available.has(wanted) && (hasRefs || wanted.startsWith('text2'))) return wanted;
  if (media === 'image') {
    if (hasRefs && available.has('image2image')) return 'image2image';
    if (available.has('text2image')) return 'text2image';
    return available.has('image2image') && hasRefs ? 'image2image' : null;
  }
  if (!hasRefs) return available.has('text2video') ? 'text2video' : null;
  if (available.has('element2video')) return 'element2video';
  if (available.has('image2video')) return 'image2video';
  return available.has('text2video') ? 'text2video' : null;
}
