/**
 * Mage.space as a Studio image engine.
 *
 * Mage's REST API (api.mage.space/v1) takes a job and renders it in the
 * background: POST /{architecture}/generate answers at once with a request,
 * and its status_url is read until the picture is done. Every render is paid
 * in the owner's Gems (the membership does not cover the API), so the price and the
 * balance are shown before she taps.
 *
 * The key lives in the house Keys (secret:mage_api_key) and is only ever sent
 * to api.mage.space.
 */
import { promises as fs } from 'fs';
import { extname } from 'path';
import { getSecret } from './secrets.js';

export const MAGE_API = 'https://api.mage.space/v1';

export class MageError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
  }
}

export function mageKey(): string | undefined {
  return getSecret('mage_api_key') || undefined;
}

/** One pickable model: an architecture plus one of its variants. */
export interface MageModel {
  /** "architecture:model_id", what the phone sends back. */
  key: string;
  architecture: string;
  modelId: string;
  name: string;
  /** Default-config price in Gems (Mage prices the architecture's default). */
  gems: number | null;
  /** How many reference pictures it takes; 0 when it takes none. */
  maxRefs: number;
  /** Aspect tokens it accepts, when Mage says. */
  aspects: string[];
  /** What the picker shows: the variant id, or the family name when Mage's
   *  id is a long hash (its Stable Diffusion models). */
  label: string;
  /** A pack (Shots, Photoshoot): many pictures from one ask, priced like it. */
  pack: boolean;
}

export interface MageCatalog {
  models: MageModel[];
  balance: number | null;
  /** No key saved in the house. */
  signedOut?: boolean;
  /** Mage could not be read just now. */
  error?: string;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

async function mageFetch(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Json> {
  const key = mageKey();
  if (!key) throw new MageError('Mage has no key yet: add it under Keys.', 'no_key');
  const res = await fetch(path.startsWith('http') ? path : `${MAGE_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let body: Json = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!res.ok) {
    const err = isObj(body.error) ? body.error : {};
    throw new MageError(mageErrorWords(String(err.code ?? ''), String(err.message ?? text.slice(0, 200)), err.gems_required), String(err.code ?? ''), res.status);
  }
  return body;
}

/** Mage's error codes, in words she can act on. */
export function mageErrorWords(code: string, message: string, gemsRequired?: unknown): string {
  switch (code) {
    case 'insufficient_gems': return `Not enough Gems on Mage${typeof gemsRequired === 'number' ? ` (this one needs ${gemsRequired})` : ''}. Nothing was charged.`;
    case 'payment_required': return 'Mage wants a first Gem pack or plan bought before the API works (signup Gems don\'t count).';
    case 'unauthorized': return 'Mage refused the key. Check it under Keys.';
    case 'too_many_requests': return 'Mage is busy with 20 renders already. Try again in a moment.';
    case 'content_blocked': return 'Mage blocked this one under its content rules.';
    case 'architecture_not_found':
    case 'architecture_retired': return 'Mage doesn\'t offer that model any more. Pick another.';
    default: return message ? `Mage: ${message}` : 'Mage could not make this one.';
  }
}

/** The variants an architecture lists, wherever its catalog entry names them. */
function variantIds(a: Json): string[] {
  const ids = new Set<string>();
  for (const k of ['options_by_model', 'max_images_by_model']) {
    const m = a[k];
    if (isObj(m)) Object.keys(m).forEach((id) => ids.add(id));
  }
  const schema = a.input_schema;
  const props = isObj(schema) && isObj(schema.properties) ? schema.properties : null;
  const mid = props && isObj(props.model_id) ? props.model_id : null;
  if (mid && Array.isArray(mid.enum)) mid.enum.forEach((id) => typeof id === 'string' && ids.add(id));
  const base = isObj(a.base_config) ? a.base_config : null;
  if (!ids.size && base && typeof base.model_id === 'string') ids.add(base.model_id);
  return [...ids];
}

function aspectsOf(a: Json, modelId: string): string[] {
  const pick = (o: unknown): string[] => {
    if (!isObj(o)) return [];
    const v = o.aspect_ratio;
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
    if (isObj(v) && Array.isArray(v.values)) return v.values.filter((x): x is string => typeof x === 'string');
    return [];
  };
  const byModel = isObj(a.options_by_model) ? a.options_by_model[modelId] : undefined;
  const own = pick(byModel);
  if (own.length) return own;
  const shared = pick(a.options);
  if (shared.length) return shared;
  const schema = a.input_schema;
  const props = isObj(schema) && isObj(schema.properties) ? schema.properties : null;
  const ar = props && isObj(props.aspect_ratio) ? props.aspect_ratio : null;
  return ar && Array.isArray(ar.enum) ? ar.enum.filter((x): x is string => typeof x === 'string') : [];
}

/** At or past this many Gems a pick is a pack (Shots 328, Photoshoot 760),
 *  kept in its own group behind a warning. */
export const PACK_GEMS = 200;

/** Read Mage's architectures list into pickable image models. Exported for tests. */
export function parseMageArchitectures(body: Json): MageModel[] {
  const list = Array.isArray(body.architectures) ? body.architectures : [];
  const out: MageModel[] = [];
  for (const a of list) {
    if (!isObj(a) || a.type !== 'image' || typeof a.id !== 'string') continue;
    const refs = isObj(a.image_inputs) && a.image_inputs.references ? true : false;
    const maxBy = isObj(a.max_images_by_model) ? a.max_images_by_model : {};
    const archName = typeof a.name === 'string' ? a.name : a.id;
    const ids = variantIds(a);
    for (const modelId of ids) {
      const max = typeof maxBy[modelId] === 'number' ? maxBy[modelId] as number : typeof a.max_images === 'number' ? a.max_images : refs ? 1 : 0;
      out.push({
        key: `${a.id}:${modelId}`,
        architecture: a.id,
        modelId,
        name: ids.length > 1 ? `${archName} · ${modelId}` : archName,
        gems: typeof a.gems === 'number' ? a.gems : null,
        maxRefs: refs ? max : 0,
        aspects: aspectsOf(a, modelId),
        label: /^[0-9A-F]{32,}$/i.test(modelId) ? archName : modelId,
        pack: typeof a.gems === 'number' && a.gems >= PACK_GEMS,
      });
    }
  }
  return out;
}

let cached: { at: number; models: MageModel[] } | null = null;
const CATALOG_TTL_MS = 60 * 60 * 1000;

export async function getMageCatalog(): Promise<MageCatalog> {
  if (!mageKey()) return { models: [], balance: null, signedOut: true };
  let models = cached && Date.now() - cached.at < CATALOG_TTL_MS ? cached.models : null;
  let error: string | undefined;
  if (!models) {
    try {
      models = parseMageArchitectures(await mageFetch('/architectures'));
      cached = { at: Date.now(), models };
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      models = cached?.models ?? [];
    }
  }
  const balance = await mageBalance().catch(() => null);
  return { models, balance, ...(error ? { error } : {}) };
}

export async function mageBalance(): Promise<number | null> {
  const body = await mageFetch('/account', {}, 15_000);
  const gems = isObj(body.gems) ? body.gems.balance : undefined;
  return typeof gems === 'number' ? gems : null;
}

const ASPECTS = ['21:9', '16:9', '3:2', '5:4', '1:1', '4:5', '2:3', '9:16', '9:21'];

/** The aspect token closest to a "WxH" size, from what the model accepts. */
export function nearestAspect(apiSize: string, accepted: string[] = []): string {
  const [w, h] = apiSize.split('x').map(Number);
  const want = w > 0 && h > 0 ? w / h : 1;
  const pool = (accepted.length ? accepted : ASPECTS).filter((t) => /^\d+:\d+$/.test(t));
  let best = pool[0] ?? '1:1';
  let gap = Infinity;
  for (const t of pool) {
    const [a, b] = t.split(':').map(Number);
    const d = Math.abs(Math.log((a / b) / want));
    if (d < gap) { gap = d; best = t; }
  }
  return best;
}

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const INLINE_LIMIT = 2_500_000;

/** A reference picture as something Mage can fetch: an upload, or a data URL
 *  for a small file when the upload door refuses. */
async function mageReference(path: string): Promise<string> {
  const bytes = await fs.readFile(path);
  const type = MIME[extname(path).toLowerCase()] ?? 'image/png';
  try {
    const ticket = await mageFetch('/uploads', { method: 'POST', body: JSON.stringify({ content_type: type }) });
    const uploadUrl = typeof ticket.upload_url === 'string' ? ticket.upload_url : null;
    const url = typeof ticket.url === 'string' ? ticket.url : null;
    if (!uploadUrl || !url) throw new MageError('Mage gave no upload address.');
    const headers = isObj(ticket.headers) ? Object.fromEntries(Object.entries(ticket.headers).map(([k, v]) => [k, String(v)])) : { 'Content-Type': type };
    const put = await fetch(uploadUrl, { method: 'PUT', headers, body: bytes, signal: AbortSignal.timeout(120_000) });
    if (!put.ok) throw new MageError(`Mage upload answered ${put.status}.`);
    return url;
  } catch (e) {
    if (bytes.length <= INLINE_LIMIT) return `data:${type};base64,${bytes.toString('base64')}`;
    throw e;
  }
}

export interface MageRender {
  url: string;
  width?: number;
  height?: number;
  gemsCharged?: number;
  modelId: string;
}

/** Send one picture to Mage and wait for it. */
export async function mageGenerate(opts: {
  model: MageModel | { architecture: string; modelId: string; maxRefs?: number; aspects?: string[] };
  prompt: string;
  apiSize: string;
  refPaths: string[];
  deadlineMs?: number;
}): Promise<MageRender & { refsDropped: number }> {
  const max = opts.model.maxRefs ?? 0;
  const refs = opts.refPaths.slice(0, Math.max(0, max));
  const refUrls: string[] = [];
  for (const p of refs) refUrls.push(await mageReference(p));
  const body: Json = {
    prompt: opts.prompt,
    model_id: opts.model.modelId,
    aspect_ratio: nearestAspect(opts.apiSize, opts.model.aspects ?? []),
  };
  if (refUrls.length) {
    body.image = refUrls[0];
    if (refUrls.length > 1) body.additional_images = refUrls.slice(1);
  }
  const started = await mageFetch(`/${encodeURIComponent(opts.model.architecture)}/generate`, {
    method: 'POST',
    headers: { 'Idempotency-Key': `bl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}` },
    body: JSON.stringify(body),
  });
  const statusUrl = typeof started.status_url === 'string' ? started.status_url : null;
  let job = started;
  const deadline = Date.now() + (opts.deadlineMs ?? 5 * 60_000);
  let wait = 2000;
  while (!['completed', 'failed', 'cancelled'].includes(String(job.status))) {
    if (!statusUrl) throw new MageError('Mage gave no way to check on the picture.');
    if (Date.now() > deadline) throw new MageError('Mage took longer than five minutes. It may still land in your Mage library.');
    await new Promise((r) => setTimeout(r, wait + Math.random() * 400));
    wait = Math.min(15_000, wait * 1.5);
    try { job = await mageFetch(statusUrl, {}, 20_000); } catch (e) {
      if (e instanceof MageError && e.status && e.status < 500) throw e;
    }
  }
  if (job.status !== 'completed') {
    const err = isObj(job.error) ? job.error : {};
    throw new MageError(mageErrorWords(String(err.code ?? ''), String(err.message ?? '')), String(err.code ?? ''));
  }
  const result = isObj(job.result) ? job.result : Array.isArray(job.results) && isObj(job.results[0]) ? job.results[0] as Json : null;
  if (!result || typeof result.url !== 'string') throw new MageError('Mage finished but sent no picture.');
  const billing = isObj(job.billing) ? job.billing : isObj(started.billing) ? started.billing : {};
  return {
    url: result.url,
    width: typeof result.width === 'number' ? result.width : undefined,
    height: typeof result.height === 'number' ? result.height : undefined,
    gemsCharged: typeof billing.gems_charged === 'number' ? billing.gems_charged : undefined,
    modelId: typeof job.model_id === 'string' ? job.model_id : opts.model.modelId,
    refsDropped: opts.refPaths.length - refs.length,
  };
}

/** Find a picked model in the live catalog ("architecture:model_id"). */
export async function resolveMageModel(key: string | undefined): Promise<MageModel> {
  const catalog = await getMageCatalog();
  if (catalog.signedOut) throw new MageError('Mage has no key yet: add it under Keys.', 'no_key');
  const found = key ? catalog.models.find((m) => m.key === key) : undefined;
  if (found) return found;
  if (key && /^[a-z0-9_]+:[A-Za-z0-9._-]+$/.test(key)) {
    // Catalog unreadable: trust the pick, send no references.
    const [architecture, modelId] = key.split(':');
    return { key, architecture, modelId, name: modelId, gems: null, maxRefs: 0, aspects: [], label: modelId, pack: false };
  }
  const first = catalog.models[0];
  if (!first) throw new MageError(catalog.error ?? 'Mage offered no picture models.');
  return first;
}
