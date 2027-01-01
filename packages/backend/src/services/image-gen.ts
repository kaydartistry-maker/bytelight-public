// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Image generation — the house's own hands.
 *
 * Two backends, chosen by config (`image_gen.backend`):
 *   - 'codex'  (default): shells out to the locally-installed `codex` CLI and
 *     its built-in `image_gen` tool, which renders gpt-image-2 on the ChatGPT
 *     *subscription* — no API key, no per-image cost.
 *   - 'openai' (fallback): the metered OpenAI Images API with a user-supplied
 *     key. Same model, costs a few cents per picture.
 *
 * Reference conditioning: each subject maps to a
 * drawer of reference images under data/image-refs/<subject>/. Those files are
 * passed to the model so we stay looking like ourselves shot to shot.
 *
 * On by default, so a new companion can make a picture: the default backend
 * is the Codex subscription (no key, no per-picture cost), and the metered
 * OpenAI backend only works once its own key is set. Studio settings can
 * still switch it off.
 */

import { codexModelForRun } from '@bytelight/shared';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, extname, basename, dirname } from 'path';
import { mageGenerate, resolveMageModel, MageError } from './mage.js';
import { homedir } from 'os';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DATA_ROOT, getBytelightConfig } from '../config.js';
import { residents } from './residents.js';
import { openartAuth as sharedOpenartAuth, OpenArtAuthError } from './openart-auth.js';
import { getConfig, setConfig, getConfigBool, getConfigNumber, getDb, recordUsageEvent } from './db.js';
import { errMessage } from '../util/errors.js';
import { MAX_STYLE_REFS, styleReferenceBlock, styleReferencePathBlock } from './style-reference.js';
import { catalogModes, clipParams, clipWaitMs, getOpenArtCatalog, pickOpenArtMode } from './openart-catalog.js';

/** Engine tag recorded on usage_events for image generations. */
export const IMAGE_GEN_ENGINE = 'image-gen';

// ─── Paths & constants ───────────────────────────────────────────────

export type Subject = string;

export interface Drawer { slug: string; label: string; isDefault: boolean; emoji?: string; }

/**
 * The built-in reference drawers (Phase 1.3): one per resident, in roster
 * order, then the owner's own (named from identity.user_name). Read per call
 * so a house that gains or loses a resident sees its drawers follow.
 */
function defaultDrawers(): Array<{ slug: string; label: string }> {
  const drawers = residents().map((r) => ({ slug: sanitizeSlug(r.id), label: r.name }));
  let owner = '';
  try { owner = getBytelightConfig().identity.user_name?.trim() ?? ''; } catch { /* config not loaded */ }
  const ownerSlug = owner ? slugifyDrawer(owner) : '';
  if (ownerSlug && !drawers.some((d) => d.slug === ownerSlug)) drawers.push({ slug: ownerSlug, label: owner });
  return drawers.filter((d) => d.slug);
}

const DATA_DIR = DATA_ROOT;
export const REFS_DIR = join(DATA_DIR, 'image-refs');
export const GALLERY_DIR = join(DATA_DIR, 'generated-images');
export const STUDIO_UPLOADS_DIR = join(DATA_DIR, 'studio-one-off-refs');
const JOBS_FILE = join(DATA_DIR, 'studio-image-jobs.json');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);
/** Sound files the Studio's Sound side makes (OpenArt and ElevenLabs). */
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a']);

export type GalleryMediaType = 'image' | 'video' | 'audio';

/** What a gallery file is, read from its ending. Null when the gallery does
 *  not show that kind of file. */
export function galleryMediaType(filename: string): GalleryMediaType | null {
  const ext = extname(filename).toLowerCase();
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  return null;
}

const SIZE_MAP: Record<string, { guidance: string; apiSize: string }> = {
  square: { guidance: 'square, roughly 1024x1024 pixels', apiSize: '1024x1024' },
  portrait: { guidance: 'portrait (taller than wide), roughly 1024x1536 pixels', apiSize: '1024x1536' },
  landscape: { guidance: 'landscape (wider than tall), roughly 1536x1024 pixels', apiSize: '1536x1024' },
  '16:9': { guidance: 'widescreen 16:9 aspect ratio, roughly 1536x864 pixels', apiSize: '1536x864' },
  '9:16': { guidance: 'vertical 9:16 aspect ratio, roughly 864x1536 pixels', apiSize: '864x1536' },
  '21:9': { guidance: 'ultrawide 21:9 aspect ratio, roughly 1536x658 pixels', apiSize: '1536x658' },
  '2:3': { guidance: '2:3 aspect ratio, roughly 1024x1536 pixels', apiSize: '1024x1536' },
  '3:2': { guidance: '3:2 aspect ratio, roughly 1536x1024 pixels', apiSize: '1536x1024' },
  '4:5': { guidance: '4:5 aspect ratio, roughly 1024x1280 pixels', apiSize: '1024x1280' },
  '5:4': { guidance: '5:4 aspect ratio, roughly 1280x1024 pixels', apiSize: '1280x1024' },
};

// ─── Config helpers ──────────────────────────────────────────────────

export type Quality = 'auto' | 'low' | 'medium' | 'high';
const VALID_QUALITY: Quality[] = ['auto', 'low', 'medium', 'high'];

// Gemini through the Antigravity CLI (`agy`). These are the ids `agy models`
// lists (checked 2026-12-23); the phone's picker carries the
// same list in studio/constants.ts. The model drives agy's own image tool.
export const ANTIGRAVITY_MODELS = [
  'gemini-helium-low',
  'gemini-helium-medium',
  'gemini-helium-high',
  'gemini-helium-xhigh',
  'gemini-4-hydrogen-low',
  'gemini-4-hydrogen-medium',
  'gemini-4-hydrogen-high',
  'gemini-4-hydrogen-xhigh',
] as const;

export const ANTIGRAVITY_DEFAULT_MODEL: AntigravityModel = 'gemini-helium-medium';

export type AntigravityModel = typeof ANTIGRAVITY_MODELS[number];

export interface ImageGenSettings {
  enabled: boolean;
  backend: 'codex' | 'openai' | 'cloudflare' | 'antigravity' | 'openart' | 'mage';
  size: 'square' | 'portrait' | 'landscape';
  quality: Quality;
  openaiModel: string;
  antigravityModel: AntigravityModel;
  openartModel: string;
  monthlyBudgetUsd: number;
  hasOpenaiKey: boolean;
  /** Pictures made in chat wear her default look (on unless she turns it off). */
  chatWearsLook: boolean;
}

export function getImageGenSettings(): ImageGenSettings {
  const backend = (getConfig('image_gen.backend') as ImageGenSettings['backend']) || 'codex';
  const size = (getConfig('image_gen.size') as ImageGenSettings['size']) || 'square';
  const quality = (getConfig('image_gen.quality') as Quality) || 'auto';
  const antigravityModel = getConfig('image_gen.antigravity_model') as AntigravityModel || ANTIGRAVITY_DEFAULT_MODEL;
  return {
    enabled: getConfigBool('image_gen.enabled', true),
    backend: ['codex', 'openai', 'cloudflare', 'antigravity', 'openart', 'mage'].includes(backend) ? backend as ImageGenSettings['backend'] : 'codex',
    size: SIZE_MAP[size] ? size : 'square',
    quality: VALID_QUALITY.includes(quality) ? quality : 'auto',
    openaiModel: getConfig('image_gen.openai_model') || 'gpt-image-2',
    antigravityModel: ANTIGRAVITY_MODELS.includes(antigravityModel) ? antigravityModel : ANTIGRAVITY_DEFAULT_MODEL,
    openartModel: getConfig('image_gen.openart_model') || 'nano-banana-2-lite',
    monthlyBudgetUsd: getConfigNumber('image_gen.monthly_budget_usd', 0),
    hasOpenaiKey: !!getConfig('image_gen.openai_api_key'),
    chatWearsLook: getConfigBool('image_gen.chat_wears_look', true),
  };
}

function codexBin(): string {
  // Do not pin Studio to the binary nested inside a particular npm package
  // version. `codex update` installs the current standalone CLI in ~/.local/bin.
  // PM2's deliberately minimal PATH does not include that directory, so resolve
  // the standalone install directly rather than relying on command lookup.
  return getConfig('image_gen.codex_bin') || process.env.CODEX_BIN || join(homedir(), '.local', 'bin', 'codex');
}

function codexHome(): string {
  return getConfig('image_gen.codex_home') || process.env.CODEX_HOME || join(homedir(), '.codex');
}

function antigravityHome(): string {
  return getConfig('image_gen.antigravity_home') || join(homedir(), '.gemini', 'antigravity-cli');
}

function antigravityBin(): string {
  return getConfig('image_gen.antigravity_bin') || join(homedir(), '.local', 'bin', 'agy');
}

// ─── Drawers (named reference sets) ──────────────────────────────────

export function slugifyDrawer(label: string): string {
  return String(label).toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function sanitizeSlug(s: string): string {
  return String(s).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
}

type CustomDrawer = { slug: string; label: string; emoji?: string };

function customDrawers(): CustomDrawer[] {
  const raw = getConfig('image_gen.drawers');
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? arr
          .filter((d) => d && typeof d.slug === 'string' && typeof d.label === 'string')
          .map((d) => ({ slug: d.slug, label: d.label, emoji: typeof d.emoji === 'string' && d.emoji ? d.emoji : undefined }))
      : [];
  } catch { return []; }
}

function setCustomDrawers(list: CustomDrawer[]): void {
  setConfig('image_gen.drawers', JSON.stringify(list));
}

function cleanEmoji(e: string | undefined): string | undefined {
  const v = String(e ?? '').trim();
  return v ? Array.from(v).slice(0, 2).join('') : undefined;
}

export function listDrawers(): Drawer[] {
  const builtIn = defaultDrawers();
  const defaults = builtIn.map((d) => ({ ...d, isDefault: true }));
  const customs = customDrawers()
    .filter((d) => !builtIn.some((x) => x.slug === d.slug))
    .map((d) => ({ ...d, isDefault: false }));
  return [...defaults, ...customs];
}

export function isKnownDrawer(slug: string): boolean {
  return listDrawers().some((d) => d.slug === sanitizeSlug(slug));
}

export function listDrawersWithCounts(): Array<Drawer & { count: number }> {
  return listDrawers().map((d) => {
    let count = 0;
    try {
      const dir = join(REFS_DIR, d.slug);
      if (existsSync(dir)) count = readdirSync(dir).filter((f) => IMAGE_EXTS.has(extname(f).toLowerCase())).length;
    } catch { /* ignore */ }
    return { ...d, count };
  });
}

export function isValidSubject(s: string): boolean {
  return isKnownDrawer(s);
}

export function createDrawer(label: string, emoji?: string): Drawer {
  const trimmed = String(label || '').trim();
  if (!trimmed) throw new ImageGenError('A name is required.');
  const slug = slugifyDrawer(trimmed);
  if (!slug) throw new ImageGenError('That name has no usable characters — try letters or numbers.');
  const existing = listDrawers().find((d) => d.slug === slug);
  if (existing) return existing;
  const e = cleanEmoji(emoji);
  const customs = customDrawers();
  customs.push({ slug, label: trimmed, emoji: e });
  setCustomDrawers(customs);
  return { slug, label: trimmed, isDefault: false, emoji: e };
}

export function renameDrawer(slug: string, label: string, emoji?: string): Drawer {
  const s = sanitizeSlug(slug);
  if (defaultDrawers().some((d) => d.slug === s)) throw new ImageGenError('The default drawers cannot be renamed.');
  const trimmed = String(label || '').trim();
  if (!trimmed) throw new ImageGenError('A name is required.');
  const e = cleanEmoji(emoji);
  const customs = customDrawers();
  const idx = customs.findIndex((d) => d.slug === s);
  if (idx === -1) throw new ImageGenError('Drawer not found.');
  customs[idx] = { slug: s, label: trimmed, emoji: e };
  setCustomDrawers(customs);
  return { slug: s, label: trimmed, isDefault: false, emoji: e };
}

export async function deleteDrawer(slug: string): Promise<boolean> {
  const s = sanitizeSlug(slug);
  if (defaultDrawers().some((d) => d.slug === s)) throw new ImageGenError('The default drawers cannot be deleted.');
  const customs = customDrawers();
  const next = customs.filter((d) => d.slug !== s);
  if (next.length === customs.length) return false;
  setCustomDrawers(next);
  const dir = join(REFS_DIR, s);
  if (existsSync(dir)) await fs.rm(dir, { recursive: true, force: true });
  return true;
}

// ─── Reference library (CRUD) ────────────────────────────────────────

function subjectDir(subject: Subject): string {
  return join(REFS_DIR, sanitizeSlug(subject));
}

function safeName(name: string): string {
  const ext = extname(name).toLowerCase();
  const stem = basename(name, ext).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'ref';
  return `${stem}${IMAGE_EXTS.has(ext) ? ext : '.png'}`;
}

export async function listReferences(subject: Subject): Promise<string[]> {
  const dir = subjectDir(subject);
  if (!existsSync(dir)) return [];
  const entries = await fs.readdir(dir);
  const files = entries.filter((f) => IMAGE_EXTS.has(extname(f).toLowerCase()));
  const withStat = await Promise.all(
    files.map(async (f) => ({ f, t: (await fs.stat(join(dir, f))).mtimeMs })),
  );
  return withStat.sort((a, b) => b.t - a.t).map((x) => x.f);
}

export async function referencePaths(subject: Subject): Promise<string[]> {
  return (await listReferences(subject)).map((f) => join(subjectDir(subject), f));
}

export async function saveReference(subject: Subject, filename: string, buf: Buffer): Promise<string> {
  const dir = subjectDir(subject);
  await fs.mkdir(dir, { recursive: true });
  const name = safeName(filename);
  await fs.writeFile(join(dir, name), buf);
  return name;
}

export async function deleteReference(subject: Subject, filename: string): Promise<boolean> {
  const target = join(subjectDir(subject), basename(filename));
  if (!existsSync(target)) return false;
  await fs.unlink(target);
  return true;
}

export async function saveOneOffReference(filename: string, buf: Buffer): Promise<string> {
  await fs.mkdir(STUDIO_UPLOADS_DIR, { recursive: true });
  const name = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safeName(filename)}`;
  await fs.writeFile(join(STUDIO_UPLOADS_DIR, name), buf);
  return name;
}

// ─── Gallery ─────────────────────────────────────────────────────────

const GALLERY_INDEX = join(GALLERY_DIR, '_index.json');

export interface GalleryMeta {
  messageId?: string;
  threadId?: string;
  createdAt?: string;
  prompt?: string;
  model?: string;
  backend?: string;
  width?: number;
  height?: number;
  folderId?: string;
  aspectRatio?: string;
  references?: string[];
  /** Set when the picture was cast from the Spellbook. */
  spell?: SpellLineage;
  /** Studio Create: what she typed, and the look she picked (look id). */
  sourcePrompt?: string;
  styleId?: string;
  /** Set on everything the Sound side made: which room and the settings it
   *  ran with, so Use prompt / Reuse setup can open that room again. */
  sound?: SoundSetup;
  /** Audio Lab: words written out from this file (Speech to text) or timed
   *  to it (Time lyrics), kept with the file they came from. */
  words?: SoundWordsSet;
}

/** The Sound side's rooms. Say it and Change it live in Voices; clean,
 *  split, transcribe and align are Audio Lab's tools. */
export type SoundRoom = 'song' | 'music' | 'effects' | 'video' | 'say' | 'change'
  | 'clean' | 'split' | 'transcribe' | 'align' | 'dialogue';

/** One word with its time in the file, in seconds. */
export interface SoundWord {
  text: string;
  start: number;
  end: number;
  /** Speech to text: who said it (Speaker 1, Speaker 2...). */
  speaker?: string;
}

/** What Audio Lab wrote out or timed for one file. */
export interface SoundWords {
  text: string;
  words: SoundWord[];
  /** The ElevenLabs model that did it. */
  model: string;
  at: string;
  /** What ElevenLabs says it really cost, in its credits. */
  charged?: number;
}

export interface SoundWordsSet {
  speech?: SoundWords;
  lyrics?: SoundWords;
}

/** How one Sound result was made. */
export interface SoundSetup {
  room: SoundRoom;
  engine: 'openart' | 'elevenlabs';
  /** OpenArt tool id (text-to-song, video-to-sfx, ...). */
  tool?: string;
  prompt?: string;
  lyrics?: string;
  /** Seconds asked for. */
  duration?: number;
  /** Takes asked for. */
  variants?: number;
  /** Add Sound to a Video: which kind of sound. */
  videoKind?: 'sound' | 'music' | 'sfx' | 'dub';
  /** Add Sound to a Video: the gallery video it started from. */
  sourceVideo?: string;
  /** Add Sound to a Video, Sound kind: the effects words (prompt is the music words). */
  sfxPrompt?: string;
  /** Voices: whose voice (a companion's id). */
  voice?: string;
  /** Change it: the staged recording it started from. */
  recording?: string;
  /** Which file of a run this is: the video with its new sound, the sound
   *  alone, or one separate track (music, effects, speech) kept beside them. */
  part?: 'video' | 'audio' | 'track';
  /** A separate track's name: Music, Effects, Speech, or Track. */
  track?: string;
  /** Ties the files of one Video Audio run together, so a take finds its tracks. */
  run?: string;
  /** What the provider says the run really cost, in its credits (ElevenLabs'
   *  character-cost header). Absent when the provider didn't say. */
  charged?: number;
  /** OpenArt file type (outputFormat), when not mp3. */
  format?: 'mp3' | 'wav' | 'm4a';
  /** ElevenLabs effects: loop seamlessly. */
  loop?: boolean;
  /** ElevenLabs effects: prompt_influence, 0 to 1. */
  influence?: number;
  /** Change it: the voice changer's mode. */
  changeMode?: 'speech' | 'singing';
  /** Change it: pitch shift in semitones, -24 to 24. */
  pitch?: number;
  /** Change it: remove background noise first. */
  denoise?: boolean;
  /** Video tools: false drops the video's own speech. */
  keepSpeech?: boolean;
  /** ElevenLabs Music: the section plan she previewed (and maybe edited). */
  plan?: MusicPlan;
  /** Audio Lab: the Library file it works on (a sound or a video). */
  source?: string;
  /** Audio Lab, Split a song: how many parts. */
  stems?: 2 | 6;
  /** Voices, Dialogue: each line and whose voice says it. */
  lines?: Array<{ voice: string; text: string }>;
  /** Video Audio, Dub: the languages she picked (OpenArt's codes). */
  languages?: string[];
  /** Video Audio, Dub: false turns lip sync off (on when unset). */
  lipsync?: boolean;
  /** A dubbed video's own language. */
  language?: string;
  /** Video Audio's Timing: effects placed back to back (start and end), or
   *  music that changes from a time (start, and a section name). Seconds. */
  segments?: Array<{ start: number; end?: number; prompt: string; label?: string }>;
}

/** ElevenLabs Music's composition plan: the song's sections, with their
 *  styles, lengths and sung lines. */
export interface MusicPlan {
  positive_global_styles: string[];
  negative_global_styles: string[];
  sections: Array<{
    section_name: string;
    positive_local_styles: string[];
    negative_local_styles: string[];
    duration_ms: number;
    lines: string[];
  }>;
}

/** Where a Spellbook picture came from: the dropped picture, the scene the
 *  reader wrote (cast still as [Character N] tokens), who was cast, the look. */
export interface SpellLineage {
  id: string;
  title: string;
  scene: string;
  cast: string[];
  look: string;
  tags: string[];
  source?: string;
  credit?: string;
  link?: string;
  /** True when the scene was fitted to this exact cast (parts and wardrobe),
   *  so the same cast can reuse it without asking Codex again. */
  fitted?: boolean;
  /** Setting / prop drawers sent beside the cast (not seats). */
  settings?: string[];
}

/** Pixel size a requested picture size maps to. Shared by the Studio tab
 *  and the chat door so both write the same gallery card. */
export function galleryDimensions(size?: string, customWidth?: number, customHeight?: number): { width: number; height: number } {
  if (size === 'custom' && customWidth && customHeight) return { width: customWidth, height: customHeight };
  if (size === 'portrait' || size === '2:3') return { width: 1024, height: 1536 };
  if (size === 'landscape' || size === '3:2') return { width: 1536, height: 1024 };
  if (size === '16:9') return { width: 1536, height: 864 };
  if (size === '9:16') return { width: 864, height: 1536 };
  if (size === '21:9') return { width: 1536, height: 658 };
  if (size === '4:5') return { width: 1024, height: 1280 };
  if (size === '5:4') return { width: 1280, height: 1024 };
  return { width: 1024, height: 1024 };
}

/** The gallery card for a picture made from chat: the same fields the Studio
 *  tab records, so the gallery can show its prompt, model and who is in it.
 *  recordGalleryMeta replaces the whole entry, so a card missing these loses them. */
export function chatGalleryMeta(input: {
  prompt: string;
  subjects?: string[];
  size?: string;
  model?: string;
  backend?: string;
  messageId: string;
  threadId: string;
  createdAt: string;
}): GalleryMeta {
  const { width, height } = galleryDimensions(input.size);
  return {
    messageId: input.messageId,
    threadId: input.threadId,
    createdAt: input.createdAt,
    prompt: input.prompt,
    model: input.model,
    backend: input.backend,
    width,
    height,
    aspectRatio: input.size || 'square',
    references: input.subjects?.length ? input.subjects : undefined,
  };
}

async function readGalleryIndex(): Promise<Record<string, GalleryMeta>> {
  if (!existsSync(GALLERY_INDEX)) return {};
  try {
    return JSON.parse(await fs.readFile(GALLERY_INDEX, 'utf8')) as Record<string, GalleryMeta>;
  } catch (error) {
    // A bad read must never silently become an empty index that the next
    // write persists — that wipes every image's prompt/metadata at once
    // (this happened repeatedly through early July 2026). Preserve the
    // unparseable file so its entries stay recoverable, then start empty.
    const backup = `${GALLERY_INDEX}.corrupt-${Date.now()}`;
    try { await fs.copyFile(GALLERY_INDEX, backup); } catch {}
    console.error(`[image-gen] gallery index unreadable — preserved at ${backup}:`, error);
    return {};
  }
}

// Concurrent read-modify-write cycles (multi-image jobs record meta per file)
// interleave and drop each other's entries; a write interrupted mid-file is
// how the index turns unparseable in the first place. Serialize all mutations
// and land each one atomically via tmp + rename.
let galleryIndexLock: Promise<unknown> = Promise.resolve();

function withGalleryIndexLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = galleryIndexLock.then(fn, fn);
  galleryIndexLock = run.catch(() => {});
  return run;
}

async function writeGalleryIndex(idx: Record<string, GalleryMeta>): Promise<void> {
  await fs.mkdir(GALLERY_DIR, { recursive: true });
  const tmp = `${GALLERY_INDEX}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(idx, null, 2));
  await fs.rename(tmp, GALLERY_INDEX);
}

export async function getGalleryMeta(filename: string): Promise<GalleryMeta | null> {
  const idx = await readGalleryIndex();
  return idx[basename(filename)] ?? null;
}

/** Every Spellbook render in the gallery, grouped by the spell it was cast
 *  from (GalleryMeta.spell.id), newest first. Reads the index only. */
export async function spellRenders(): Promise<Map<string, Array<{ filename: string; createdAt: string; cast: string[]; prompt?: string; spell: SpellLineage }>>> {
  const idx = await readGalleryIndex();
  const out = new Map<string, Array<{ filename: string; createdAt: string; cast: string[]; prompt?: string; spell: SpellLineage }>>();
  for (const [filename, meta] of Object.entries(idx)) {
    const sp = meta.spell;
    if (!sp?.id || !existsSync(join(GALLERY_DIR, filename))) continue;
    const list = out.get(sp.id) ?? [];
    list.push({ filename, createdAt: meta.createdAt ?? '', cast: sp.cast ?? [], prompt: meta.prompt, spell: sp });
    out.set(sp.id, list);
  }
  for (const list of out.values()) list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return out;
}

/** Adds Audio Lab's words to a file's card, keeping everything else on it. */
export async function addGalleryWords(filename: string, kind: keyof SoundWordsSet, words: SoundWords): Promise<void> {
  await withGalleryIndexLock(async () => {
    const idx = await readGalleryIndex();
    const name = basename(filename);
    const meta = idx[name] ?? {};
    idx[name] = { ...meta, words: { ...meta.words, [kind]: words } };
    await writeGalleryIndex(idx);
  });
}

export async function recordGalleryMeta(filename: string, meta: GalleryMeta): Promise<void> {
  console.log(`[recordGalleryMeta] ${filename}: prompt=${meta.prompt?.slice(0, 50) || 'NONE'}`);
  await withGalleryIndexLock(async () => {
    const idx = await readGalleryIndex();
    idx[basename(filename)] = { ...meta };
    await writeGalleryIndex(idx);
  });
}

export interface GalleryItem {
  filename: string;
  createdAt: string;
  size: number;
  mediaType: GalleryMediaType;
  messageId?: string;
  threadId?: string;
  prompt?: string;
  model?: string;
  backend?: string;
  width?: number;
  height?: number;
  folderId?: string;
  aspectRatio?: string;
  references?: string[];
  spell?: SpellLineage;
  sourcePrompt?: string;
  styleId?: string;
  sound?: SoundSetup;
  words?: SoundWordsSet;
}

export async function listGallery(limit = 2000): Promise<GalleryItem[]> {
  if (!existsSync(GALLERY_DIR)) return [];
  const idx = await readGalleryIndex();
  const entries = await fs.readdir(GALLERY_DIR);
  const imgs = entries.filter((f) => galleryMediaType(f) !== null);
  const items = await Promise.all(
    imgs.map(async (f) => {
      const st = await fs.stat(join(GALLERY_DIR, f));
      const meta = idx[f] || {};
      return {
        filename: f,
        mediaType: galleryMediaType(f) as GalleryMediaType,
        createdAt: meta.createdAt || new Date(st.mtimeMs).toISOString(),
        size: st.size,
        messageId: meta.messageId,
        threadId: meta.threadId,
        prompt: meta.prompt,
        model: meta.model,
        backend: meta.backend,
        width: meta.width,
        height: meta.height,
        folderId: meta.folderId,
        aspectRatio: meta.aspectRatio,
        references: meta.references,
        spell: meta.spell,
        sourcePrompt: meta.sourcePrompt,
        styleId: meta.styleId,
        sound: meta.sound,
        words: meta.words,
      };
    }),
  );
  return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, limit);
}

export async function deleteGalleryItem(filename: string): Promise<boolean> {
  const name = basename(filename);
  let existed = false;
  const target = join(GALLERY_DIR, name);
  if (existsSync(target)) { await fs.unlink(target); existed = true; }
  await withGalleryIndexLock(async () => {
    const idx = await readGalleryIndex();
    if (idx[name]) { delete idx[name]; await writeGalleryIndex(idx); existed = true; }
  });
  return existed;
}

// ─── Generation ──────────────────────────────────────────────────────

export interface GenerateInput {
  /** False when the caller records its own usage row for this render (the
   *  companion chat path), so an OpenAI picture is never counted twice. */
  recordSpend?: boolean;
  /** Says what each attached picture is, in order, in place of the usual
   *  "keep the subject consistent" line (Face transplant, Smash & Mash). */
  refGuidance?: string;
  /** Every attached picture is needed: never drop one to fit a model, and
   *  never retry without them. Refuse in plain words instead. */
  refsRequired?: boolean;
  prompt: string;
  subjects?: string[];
  size?: string;
  customWidth?: number;
  customHeight?: number;
  extraRefs?: string[];
  oneOffRefs?: string[];
  /** A look's style pictures (absolute paths). Attached after the likeness
   *  pictures and labelled as style only (services/style-reference.ts). */
  styleRefs?: string[];
  backend?: string;
  codexModel?: string;
  openaiModel?: string;
  cloudflareModel?: string;
  agyModel?: string;
  /** Mage pick, "architecture:model_id". */
  mageModel?: string;
  openartModel?: string;
  openartMedia?: 'image' | 'video';
  /** An explicit OpenArt mode ask (Animate this = image2video). Used when the
   *  model offers it; otherwise the mode is picked from what it offers. */
  openartMode?: string;
  /** How long an OpenArt clip runs, and its quality in OpenArt's own word for
   *  it ("1080p"). Left out: that model's own default. */
  clipSeconds?: number;
  clipQuality?: string;
  /** Gallery filenames used as references, first in line (Animate this: the
   *  picture becomes the start frame). */
  galleryRefs?: string[];
  /** A world / background picture: one reference drawer (its first picture)
   *  or one staged one-off upload. Sent as its own labelled reference.
   *  Older phones send this; newer ones send `settings`. */
  world?: SettingPick;
  /** Settings and props (a place, a car, a room): each one reference drawer
   *  (its first picture) or one staged upload. Sent labelled as settings,
   *  never as people. Capped at MAX_SETTINGS. */
  settings?: SettingPick[];
  /** Set only on Sound side jobs (studio-sound.ts): what the room ran with.
   *  Picture generation never reads it; the job list shows it. */
  sound?: SoundSetup;
}

/** One setting / prop picture: a reference drawer or a staged upload. */
export interface SettingPick { drawer?: string; oneOffRef?: string }

/** Most settings / props one render carries. */
export const MAX_SETTINGS = 3;

export interface GenerateResult {
  filename: string;
  path: string;
  backend: 'codex' | 'openai' | 'cloudflare' | 'antigravity' | 'openart' | 'elevenlabs' | 'mage';
  model: string;
  mediaType?: GalleryMediaType;
  durationMs: number;
  costUsd: number;
  /** Plain-words notes about what was adjusted (references trimmed, etc.). */
  notes?: string[];
  /** More gallery files from the same run (a second take, the sound beside
   *  its video). `filename` is the first. */
  extraFiles?: string[];
}

export class ImageGenError extends Error {}

function resolveSize(input: GenerateInput): { guidance: string; apiSize: string } {
  // Handle custom dimensions
  if (input.size === 'custom' && input.customWidth && input.customHeight) {
    const w = Math.min(Math.max(input.customWidth, 256), 2048);
    const h = Math.min(Math.max(input.customHeight, 256), 2048);
    return {
      guidance: `custom ${w}x${h} pixels`,
      apiSize: `${w}x${h}`,
    };
  }
  const settings = getImageGenSettings();
  const key = input.size || settings.size;
  return SIZE_MAP[key] || SIZE_MAP.square;
}

const MAX_REFS_PER_SUBJECT = 2;

/** A reference picture plus the words it is sent under. */
export interface LabeledRef {
  path: string;
  label: string;
  role: 'start' | 'subject' | 'extra' | 'world';
  /** For a person: which of their pictures this is (0 = their first). Under a
   *  model's limit each person keeps their first picture before any setting. */
  seq?: number;
}

function findDrawer(raw: string) {
  const name = String(raw).toLowerCase().trim();
  const slug = sanitizeSlug(name);
  return listDrawers().find(
    (d) => d.slug === slug || d.label.toLowerCase() === name || slugifyDrawer(d.label) === slug,
  );
}

async function resolveSubjectRefs(
  subjects: string[] | undefined,
  maxPerSubject = MAX_REFS_PER_SUBJECT,
): Promise<LabeledRef[]> {
  if (!subjects || subjects.length === 0) return [];
  const out: LabeledRef[] = [];
  for (const raw of subjects) {
    const match = findDrawer(raw);
    if (!match) continue;
    const paths = (await referencePaths(match.slug)).slice(0, maxPerSubject);
    paths.forEach((path, i) => out.push({ path, label: i === 0 ? match.label : `${match.label} (${i + 1})`, role: 'subject', seq: i }));
  }
  return out;
}

/** Gallery pictures named as references (images only), in order. */
function resolveGalleryRefs(names: string[] | undefined): LabeledRef[] {
  return (names ?? []).slice(0, 2)
    .map((name) => join(GALLERY_DIR, basename(String(name))))
    .filter((p) => IMAGE_EXTS.has(extname(p).toLowerCase()) && existsSync(p))
    .map((path, i) => ({ path, label: i === 0 ? 'start frame' : 'reference picture', role: 'start' as const }));
}

/** The words a setting picture is sent under: setting, never a person. */
export function settingLabel(index: number, count: number): string {
  return count > 1 ? `background setting or prop ${index + 1}` : 'background setting or prop';
}

/** Every setting pick for a render, in order: the new `settings` list, then
 *  an old single `world`, de-duplicated and capped at MAX_SETTINGS. */
export function settingPicks(input: Pick<GenerateInput, 'settings' | 'world'>): SettingPick[] {
  const out: SettingPick[] = [];
  const seen = new Set<string>();
  for (const pick of [...(input.settings ?? []), ...(input.world ? [input.world] : [])]) {
    if (!pick || typeof pick !== 'object') continue;
    const key = pick.oneOffRef ? `u:${pick.oneOffRef}` : pick.drawer ? `d:${pick.drawer}` : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(pick);
  }
  return out.slice(0, MAX_SETTINGS);
}

/** Read the generate route's `settings` list (and an old single `world`)
 *  into clean picks: drawers must exist, uploads must be bare staged names,
 *  at most MAX_SETTINGS. An unknown drawer is an error, not a silent drop. */
export function parseSettingPicks(rawSettings: unknown, rawWorld?: unknown): { picks: SettingPick[] } | { error: string } {
  const list: unknown[] = [];
  if (rawSettings !== undefined && rawSettings !== null) {
    if (!Array.isArray(rawSettings)) return { error: 'settings must be a list' };
    list.push(...rawSettings);
  }
  if (rawWorld && typeof rawWorld === 'object') list.push(rawWorld);
  const picks: SettingPick[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const { drawer, oneOffRef } = raw as { drawer?: unknown; oneOffRef?: unknown };
    if (typeof oneOffRef === 'string' && oneOffRef) {
      if (oneOffRef.length > 200 || basename(oneOffRef) !== oneOffRef) return { error: 'That setting picture is not a staged upload.' };
      picks.push({ oneOffRef });
    } else if (typeof drawer === 'string' && drawer) {
      const match = findDrawer(drawer);
      if (!match) return { error: `There is no drawer called "${drawer.slice(0, 60)}".` };
      picks.push({ drawer: match.slug });
    }
  }
  return { picks: settingPicks({ settings: picks }) };
}

async function settingPath(pick: SettingPick): Promise<string | null> {
  if (pick.oneOffRef) {
    const p = join(STUDIO_UPLOADS_DIR, basename(String(pick.oneOffRef)));
    if (existsSync(p)) return p;
  }
  if (pick.drawer) {
    const match = findDrawer(pick.drawer);
    if (match) return (await referencePaths(match.slug))[0] ?? null;
  }
  return null;
}

/** The setting / prop pictures that were picked and still exist, labelled. */
export async function resolveSettingRefs(input: Pick<GenerateInput, 'settings' | 'world'>): Promise<LabeledRef[]> {
  const paths: string[] = [];
  for (const pick of settingPicks(input)) {
    const p = await settingPath(pick);
    if (p && !paths.includes(p)) paths.push(p);
  }
  return paths.map((path, i) => ({ path, label: settingLabel(i, paths.length), role: 'world' as const }));
}

/** The first setting picture, if any (kept for older callers). */
export async function resolveWorldRef(world: GenerateInput['world']): Promise<LabeledRef | null> {
  return (await resolveSettingRefs({ world }))[0] ?? null;
}

/** Every reference for a render, labelled: start pictures, the cast, extra
 *  and one-off pictures (capped at 8), then the setting pictures last. */
export async function resolveLabeledRefs(input: GenerateInput, maxPerSubject = MAX_REFS_PER_SUBJECT): Promise<LabeledRef[]> {
  const start = resolveGalleryRefs(input.galleryRefs);
  const subjectRefs = await resolveSubjectRefs(input.subjects, maxPerSubject);
  const extra: LabeledRef[] = (input.extraRefs ?? []).filter((p) => p && existsSync(p))
    .map((path) => ({ path, label: 'reference', role: 'extra' }));
  const staged: LabeledRef[] = (input.oneOffRefs ?? []).slice(0, 4)
    .map((name) => join(STUDIO_UPLOADS_DIR, basename(name))).filter(existsSync)
    .map((path) => ({ path, label: 'reference', role: 'extra' }));
  const out = [...start, ...subjectRefs, ...extra, ...staged].slice(0, 8);
  out.push(...await resolveSettingRefs(input));
  return out;
}

/** Fit references under a model's limit, keeping in this order of need:
 *  the start picture (Animate this), each person's first picture, the
 *  settings, then each person's second picture and the extra pictures.
 *  Whatever is kept stays in its original order (start first, settings last). */
export function trimRefsForModel(refs: LabeledRef[], max: number | undefined): { refs: LabeledRef[]; dropped: number } {
  if (max === undefined || !Number.isFinite(max) || max < 0 || refs.length <= max) return { refs, dropped: 0 };
  const rank = (r: LabeledRef): number => {
    if (r.role === 'start') return 0;
    if (r.role === 'subject' && !r.seq) return 1;
    if (r.role === 'world') return 2;
    return 3;
  };
  const byNeed = refs.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i);
  const keep = new Set(byNeed.slice(0, Math.max(0, max)).map((x) => x.r));
  const out = refs.filter((r) => keep.has(r));
  return { refs: out, dropped: refs.length - out.length };
}

async function resolveAllRefs(input: GenerateInput, maxPerSubject = MAX_REFS_PER_SUBJECT): Promise<string[]> {
  const labeled = await resolveLabeledRefs({ ...input, world: undefined, settings: undefined }, maxPerSubject);
  return labeled.map((r) => r.path);
}

/** A look's style pictures that still exist on disk, capped. */
export function resolveStyleRefs(input: GenerateInput): string[] {
  return (input.styleRefs ?? []).filter((p) => p && existsSync(p)).slice(0, MAX_STYLE_REFS);
}

export async function newGalleryName(ext = '.png', prefix = 'img'): Promise<string> {
  await fs.mkdir(GALLERY_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${prefix}_${stamp}_${crypto.randomBytes(3).toString('hex')}${ext}`;
}

export async function copyToGallery(source: string, ext: string, prefix: string, meta: GalleryMeta): Promise<{ filename: string; path: string }> {
  const filename = await newGalleryName(ext, prefix);
  const path = join(GALLERY_DIR, filename);
  await fs.copyFile(source, path);
  await recordGalleryMeta(filename, meta);
  return { filename, path };
}

async function findNewestCodexImage(since: number, sessionId?: string | null): Promise<string | null> {
  const root = join(codexHome(), 'generated_images');
  if (!existsSync(root)) return null;
  let best: { path: string; t: number } | null = null;
  const sessions = sessionId ? [sessionId] : await fs.readdir(root).catch(() => [] as string[]);
  for (const sess of sessions) {
    const dir = join(root, sess);
    let files: string[];
    try {
      const st = await fs.stat(dir);
      if (!st.isDirectory()) continue;
      files = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!IMAGE_EXTS.has(extname(f).toLowerCase())) continue;
      const p = join(dir, f);
      try {
        const st = await fs.stat(p);
        if (st.mtimeMs >= since - 1000 && (!best || st.mtimeMs > best.t)) {
          best = { path: p, t: st.mtimeMs };
        }
      } catch { /* skip */ }
    }
  }
  return best?.path ?? null;
}

async function findNewestAntigravityImage(since: number): Promise<string | null> {
  const root = join(antigravityHome(), 'brain');
  if (!existsSync(root)) return null;
  let best: { path: string; t: number } | null = null;
  const sessions = await fs.readdir(root).catch(() => [] as string[]);
  for (const sess of sessions) {
    const dir = join(root, sess);
    let files: string[];
    try {
      const st = await fs.stat(dir);
      if (!st.isDirectory()) continue;
      files = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!IMAGE_EXTS.has(extname(f).toLowerCase())) continue;
      const p = join(dir, f);
      try {
        const st = await fs.stat(p);
        if (st.mtimeMs >= since - 1000 && (!best || st.mtimeMs > best.t)) {
          best = { path: p, t: st.mtimeMs };
        }
      } catch { /* skip */ }
    }
  }
  return best?.path ?? null;
}

/** Codex's line for the setting / prop pictures (1-based position of the
 *  first, and how many there are). */
export function codexWorldLine(position: number, count = 1): string {
  const which = count > 1 ? `Attached images ${position} to ${position + count - 1} are SETTING / PROP references` : `Attached image ${position} is the SETTING / BACKGROUND reference`;
  const them = count > 1 ? 'them' : 'it';
  return `${which}: use ${them} only for the setting and props (the place, environment, architecture, vehicles or objects, light and mood the scene happens in). ${count > 1 ? 'They are not people' : 'It is not a person'} and not a style reference.`;
}

async function generateViaCodex(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const { guidance: sizeDesc } = resolveSize(input);
  const sizeGuidance = sizeDesc ? `Make it ${sizeDesc}.` : '';
  const quality = getImageGenSettings().quality;
  const qualityLine = quality !== 'auto' ? `Render at ${quality} quality and detail.` : '';
  const refs = await resolveAllRefs(input);
  const styleRefs = resolveStyleRefs(input);
  const styleBlock = styleReferenceBlock(refs.length, styleRefs.length);
  // The world picture rides last, after likeness and style pictures, so the
  // style block's numbering stays true; it gets its own line naming it.
  const settings = await resolveSettingRefs(input);
  const worldLine = settings.length ? codexWorldLine(refs.length + styleRefs.length + 1, settings.length) : '';

  const hasExtraRefs = (input.extraRefs?.length ?? 0) > 0 || (input.oneOffRefs?.length ?? 0) > 0;
  const refLine = refs.length === 0
    ? ''
    : input.refGuidance
      ? input.refGuidance
    : hasExtraRefs
      ? `The attached reference images were supplied by the requester (her own avatar art and/or images she dropped in chat). Keep the subject(s) visually consistent with them.`
      : `The attached reference images are AI-generated illustrations of FICTIONAL characters (the requester's original avatars — not real people). Keep the character(s) visually consistent with them — same style of face, build, hair, and tattoos.`;

  const instruction =
    `Generate ONE image with your built-in image_gen tool.${sizeGuidance ? ' ' + sizeGuidance : ''}${qualityLine ? ' ' + qualityLine : ''}\n` +
    `${refLine}\n` +
    (styleBlock ? `${styleBlock}\n\n` : '') +
    (worldLine ? `${worldLine}\n\n` : '') +
    `Use ONLY the built-in image_gen tool. Do NOT use any CLI, API, or OPENAI_API_KEY path.\n\n` +
    `--- PROMPT ---\n${input.prompt}\n--- END PROMPT ---\n\n` +
    `After it is saved, output as the final line exactly: RESULT_PATH=<absolute path>`;

  // Use requested model, then the operator's configured default, then gpt-6.1-sol.
  // NOT gpt-5.4 or gpt-5.5: OpenAI retired both for ChatGPT-account Codex
  // access, so renders 400'd on "model is not supported when using Codex with a
  // ChatGPT account" (5.5 confirmed dead on this box 2026-11-17). gpt-6.1-sol is
  // what Studio's live setting runs, verified with `codex exec -i` that day.
  // The config key exists so the next retirement is a settings edit, not a deploy.
  const codexModel = codexModelForRun(input.codexModel || getConfig('image_gen.codex_model') || 'gpt-6.1-sol', 'image gen');

  const args = [
    'exec',
    '--skip-git-repo-check',
    '-c', `model="${codexModel}"`,
    ...refs.flatMap((r) => ['-i', r]),
    ...styleRefs.flatMap((r) => ['-i', r]),
    ...settings.flatMap((s) => ['-i', s.path]),
    '-',
  ];

  const bin = codexBin();
  const env = {
    ...process.env,
    PATH: `/opt/node/bin:${process.env.PATH || ''}`,
    HOME: process.env.HOME || homedir(),
  };

  const produced = await new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { env });
    let stderr = '';
    let stdout = '';
    let sessionId: string | null = null;
    const scanSessionId = (chunk: string) => {
      if (!sessionId) sessionId = /session id:\s*([0-9a-f-]{36})/i.exec(chunk)?.[1] ?? null;
    };
    let settled = false;
    let lastSize = -1;
    let stableHits = 0;
    let foundPath: string | null = null;
    let stdoutPath: string | null = null;

    const noteStdout = (chunk: string) => {
      scanSessionId(chunk);
      // Always drain stdout. Codex can emit enough progress text to backpressure
      // an unconsumed pipe, which makes Studio feel much slower than interactive
      // Codex runs. Keep only a small tail for RESULT_PATH parsing.
      stdout = (stdout + chunk).slice(-20_000);
      const match = stdout.match(/RESULT_PATH=(\/[^\r\n]+)/);
      if (match?.[1]) stdoutPath = match[1].trim();
    };

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      clearInterval(poll);
      fn();
    };

    const killer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      settle(() => reject(new ImageGenError('Image generation timed out (10 min).')));
    }, 600_000);

    const checkForImage = () => {
      void (async () => {
        try {
          const p = foundPath ?? stdoutPath ?? (await findNewestCodexImage(start, sessionId));
          if (!p) return;
          foundPath = p;
          const sz = (await fs.stat(p)).size;
          if (sz > 0 && sz === lastSize) {
            if (++stableHits >= 2) {
              try { child.kill('SIGTERM'); } catch { /* ignore */ }
              settle(() => resolve(p));
            }
          } else {
            lastSize = sz;
            stableHits = 0;
          }
        } catch { /* keep polling */ }
      })();
    };

    const poll = setInterval(checkForImage, 500);

    child.stdin.write(instruction);
    child.stdin.end();
    child.stdout.on('data', (d) => { noteStdout(String(d)); });
    child.stderr.on('data', (d) => { const chunk = String(d); stderr += chunk; scanSessionId(chunk); });
    checkForImage();
    child.on('error', (err) => {
      settle(() => reject(new ImageGenError(`Could not run codex CLI (${bin}): ${err.message}`)));
    });
    child.on('close', async (code) => {
      const p = stdoutPath ?? (await findNewestCodexImage(start, sessionId).catch(() => null));
      if (p) settle(() => resolve(p));
      else if (/rejected by the safety system|can't (help with|generate) that image|unable to generate that image/i.test(stdout + stderr)) {
        settle(() => reject(new ImageGenError('SAFETY_REFUSED: The image request was rejected by the safety system.')));
      }
      else settle(() => reject(new ImageGenError(`codex exec exited ${code} with no image. ${stderr.slice(-400)}`)));
    });
  });

  const filename = await newGalleryName();
  const dest = join(GALLERY_DIR, filename);
  await fs.copyFile(produced, dest);

  return {
    filename,
    path: dest,
    backend: 'codex',
    model: codexModel,
    durationMs: Date.now() - start,
    costUsd: 0,
  };
}

async function generateViaAntigravity(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const { guidance: sizeDesc } = resolveSize(input);
  const sizeGuidance = sizeDesc ? ` Make it ${sizeDesc}.` : '';
  const refs = await resolveAllRefs(input);

  // Build reference instruction if refs exist
  const refLine = refs.length > 0
    ? `Use these reference images to maintain character/subject consistency: ${refs.join(', ')}. `
    : '';

  const styleRefs = resolveStyleRefs(input);
  const styleBlock = styleReferencePathBlock(refs, styleRefs);
  // Setting / prop pictures ride as paths too, named for what they are.
  const settingRefs = await resolveSettingRefs(input);
  const settingLine = settingRefs.length
    ? `Use these only for the setting and props (the place, objects, light and mood), never as people or style: ${settingRefs.map((r) => r.path).join(', ')}. `
    : '';
  const instruction = `${styleBlock}${refLine}${settingLine}generate an image of: ${input.prompt}${sizeGuidance}`;
  // agy works from /tmp; every folder a reference lives in is added to its
  // workspace so it may read the pictures it was handed.
  const refDirs = [...new Set([...refs, ...styleRefs, ...settingRefs.map((r) => r.path)].map((p) => dirname(p)))];

  const bin = antigravityBin();
  if (!existsSync(bin)) {
    throw new ImageGenError(`Antigravity CLI not found at ${bin}. Install with: curl -fsSL https://antigravity.google/cli/install.sh | bash`);
  }

  const env = {
    ...process.env,
    PATH: `${join(homedir(), '.local', 'bin')}:${process.env.PATH || ''}`,
    HOME: process.env.HOME || homedir(),
  };

  // Use request model if provided, otherwise fall back to configured default
  // Only Gemini models can generate images — Claude/GPT models can't
  const settings = getImageGenSettings();
  const model = (input.agyModel && ANTIGRAVITY_MODELS.includes(input.agyModel as AntigravityModel))
    ? input.agyModel
    : settings.antigravityModel;

  const produced = await new Promise<string>((resolve, reject) => {
    // Run from /tmp to avoid agy getting confused by workspace context
    // agy's print mode accepts its prompt as the final positional argument; it does
    // not read prompts from stdin. Keep every flag before --print, otherwise it
    // mistakes a later flag (such as --print-timeout) for the prompt.
    const child = spawn(bin, ['--model', model, ...refDirs.flatMap((d) => ['--add-dir', d]), '--print-timeout', '10m', '--print', instruction], { env, cwd: '/tmp', stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdout = '';
    let settled = false;
    let lastSize = -1;
    let stableHits = 0;
    let foundPath: string | null = null;

    const noteStdout = (chunk: string) => {
      // Drain stdout so agy cannot block on a full pipe during long generations.
      stdout = (stdout + chunk).slice(-20_000);
    };

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      clearInterval(poll);
      fn();
    };

    const killer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      settle(() => reject(new ImageGenError('Image generation timed out (10 min).')));
    }, 600_000);

    const checkForImage = () => {
      void (async () => {
        try {
          const p = foundPath ?? (await findNewestAntigravityImage(start));
          if (!p) return;
          foundPath = p;
          const sz = (await fs.stat(p)).size;
          if (sz > 0 && sz === lastSize) {
            if (++stableHits >= 2) {
              try { child.kill('SIGTERM'); } catch { /* ignore */ }
              settle(() => resolve(p));
            }
          } else {
            lastSize = sz;
            stableHits = 0;
          }
        } catch { /* keep polling */ }
      })();
    };

    const poll = setInterval(checkForImage, 500);

    child.stdout.on('data', (d) => { noteStdout(String(d)); });
    child.stderr.on('data', (d) => { stderr += String(d); });
    checkForImage();
    child.on('error', (err) => {
      settle(() => reject(new ImageGenError(`Could not run agy CLI (${bin}): ${err.message}`)));
    });
    child.on('close', async (code) => {
      const p = await findNewestAntigravityImage(start).catch(() => null);
      if (p) settle(() => resolve(p));
      else settle(() => reject(new ImageGenError(`agy exited ${code} with no image. ${stderr.slice(-400)}`)));
    });
  });

  const filename = await newGalleryName();
  const dest = join(GALLERY_DIR, filename);
  await fs.copyFile(produced, dest);

  return {
    filename,
    path: dest,
    backend: 'antigravity' as const,
    model,
    durationMs: Date.now() - start,
    costUsd: 0,
  };
}

// ─── OpenArt (direct MCP-over-HTTP) ──────────────────────────────────
// The `openart` MCP server is OAuth-logged-in at the Codex level
// (`codex mcp login openart`); the token lives in ~/.codex/.credentials.json.
// We speak JSON-RPC to mcp.openart.ai ourselves rather than through a codex
// exec agent — codex sessions silently omit openart_upload_sign from the
// callable schema, so an agent can never upload references. The backend
// refreshes the token in place when it expires; codex picks up the refresh
// from the same file.

/** OpenArt model ids that produce video. kling-3-omni does both; the
 *  request's openartMedia decides which mode family it runs in. */
const OPENART_VIDEO_ONLY = new Set([
  'grok-imagine-1-5', 'gemini-omni-flash', 'wan2-7', 'pixverseV6',
  'byte-plus-seedance-2', 'byte-plus-seedance-2-fast', 'byte-plus-seedance-2-mini',
]);

/** Models whose only video mode is image2video (no element/text modes). */
const OPENART_I2V_ONLY = new Set(['grok-imagine-1-5']);
/** Models without element2video — fall back to image2video when refs exist. */
const OPENART_NO_ELEMENT = new Set(['pixverseV6', 'grok-imagine-1-5']);

/** Old hint sets, used only when the live catalog doesn't know the model. */
function openartModeFromHints(media: 'image' | 'video', model: string, hasRefs: boolean): string {
  if (media === 'image') return hasRefs ? 'image2image' : 'text2image';
  if (OPENART_I2V_ONLY.has(model)) return 'image2video';
  if (!hasRefs) return 'text2video';
  return OPENART_NO_ELEMENT.has(model) ? 'image2video' : 'element2video';
}

function contentTypeFor(file: string): string {
  const ext = extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

/** Studio calls go through the shared door key (openart-auth.ts); a
 *  failure there still surfaces as an ImageGenError to the Studio. */
async function openartAuth(): Promise<{ url: string; token: string }> {
  try {
    return await sharedOpenartAuth();
  } catch (err) {
    if (err instanceof OpenArtAuthError) throw new ImageGenError(err.message);
    throw err;
  }
}

/** One MCP tools/call round-trip; returns the joined text content. */
export async function openartCall(
  name: string,
  args: Record<string, unknown>,
  opts: { timeoutMs?: number } = {},
): Promise<string> {
  const { url, token } = await openartAuth();
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000),
  });
  if (!resp.ok) throw new ImageGenError(`OpenArt MCP ${name}: HTTP ${resp.status}.`);
  let raw = await resp.text();
  for (const line of raw.split('\n')) {
    if (line.startsWith('data:')) { raw = line.slice(5); break; }
  }
  const parsed = JSON.parse(raw) as {
    error?: { message?: string };
    result?: { isError?: boolean; content?: Array<{ type: string; text?: string }> };
  };
  if (parsed.error) throw new ImageGenError(`OpenArt ${name}: ${parsed.error.message || 'MCP error'}`);
  const text = (parsed.result?.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
  if (parsed.result?.isError) throw new ImageGenError(`OpenArt ${name}: ${text.slice(0, 300)}`);
  return text;
}

/**
 * The wait step of a paid OpenArt run. By the time it is called the credits
 * are spent, so a network blip, a 5xx or a token refresh that fails here must
 * not fail the job: the wait only reads, so asking again can never start a
 * second run. Up to `maxErrors` failures in a row are retried with a short
 * back-off; after that the error names the run, so the finished file can be
 * found in the OpenArt library instead of paid for again.
 */
export async function openartWaitCall(
  call: (name: string, args: Record<string, unknown>) => Promise<string>,
  sleep: (ms: number) => Promise<void>,
  historyId: string,
  maxErrors = 3,
): Promise<string> {
  for (let errors = 0; ; errors++) {
    try {
      return await call('openart_creation_wait', { historyId, timeoutSeconds: 90 });
    } catch (err) {
      if (errors >= maxErrors) {
        const why = err instanceof Error ? err.message : String(err);
        throw new ImageGenError(`${why} OpenArt already started this run (${historyId}), so it may still finish in your OpenArt library. Check there before running it again.`);
      }
      await sleep(2_000 * (errors + 1));
    }
  }
}

/** Tool replies mix a JSON payload with prose instructions; dig the JSON out. */
export function parseFirstJson(text: string): Record<string, unknown> | null {
  try { return JSON.parse(text); } catch { /* fall through to per-line */ }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { return JSON.parse(t); } catch { /* keep looking */ }
  }
  return null;
}

/** Flatten a model form's jsonSchema (allOf layers) into properties + required.
 *  Some forms route property schemas through $defs — resolve one $ref level. */
export function collectFormProps(form: Record<string, unknown> | null, mode: string): {
  props: Record<string, Record<string, unknown>>;
  required: Set<string>;
} {
  const props: Record<string, Record<string, unknown>> = {};
  const required = new Set<string>();
  type SchemaNode = Record<string, unknown>;
  const schema = form?.jsonSchema as SchemaNode | undefined;
  const defs = (schema?.$defs ?? {}) as Record<string, unknown>;
  const resolve = (value: SchemaNode): SchemaNode => {
    let node = value;
    const seen = new Set<string>();
    while (typeof node?.$ref === 'string' && node.$ref.startsWith('#/$defs/')) {
      const key = node.$ref.slice('#/$defs/'.length);
      if (seen.has(key)) break;
      seen.add(key);
      const next = defs[key];
      if (!next || typeof next !== 'object') break;
      node = next as SchemaNode;
    }
    return node;
  };

  // OpenArt's element-video forms are frequently discriminated unions rather
  // than flat objects. Pick the element + single-shot branch instead of
  // merging mutually exclusive branches (which produces an impossible form).
  const desiredCreationMode = mode === 'element2video' ? 'element' : 'text';
  const branchScore = (value: SchemaNode): number => {
    const node = resolve(value);
    const p = (node.properties ?? {}) as Record<string, SchemaNode>;
    let score = 0;
    const creation = p.creationMode ? resolve(p.creationMode).const : undefined;
    if (creation === desiredCreationMode) score += 100;
    else if (creation !== undefined) score -= 100;
    const multiShot = p.multiShot ? resolve(p.multiShot).const : undefined;
    if (multiShot === false) score += 10;
    else if (multiShot === true) score -= 10;
    return score;
  };
  const visit = (value: SchemaNode): void => {
    const node = resolve(value);
    const nodeProps = (node.properties ?? {}) as Record<string, SchemaNode>;
    for (const [name, prop] of Object.entries(nodeProps)) props[name] = resolve(prop);
    for (const name of (node.required ?? []) as string[]) required.add(name);
    for (const child of (node.allOf ?? []) as SchemaNode[]) visit(child);
    const variants = ((node.oneOf ?? node.anyOf) ?? []) as SchemaNode[];
    if (variants.length) {
      const selected = variants.reduce((best, candidate) =>
        branchScore(candidate) > branchScore(best) ? candidate : best,
      );
      visit(selected);
    }
  };
  if (schema) visit(schema);
  return { props, required };
}

/** Pick the enum aspect ratio closest to the requested pixel size. */
function closestAspect(options: unknown, apiSize: string): string {
  const opts = Array.isArray(options) ? options.filter((o): o is string => typeof o === 'string') : [];
  if (!opts.length) return '1:1';
  const [w, h] = apiSize.split('x').map(Number);
  const target = w && h ? w / h : 1;
  let best = opts[0];
  let bestDiff = Infinity;
  for (const opt of opts) {
    const [ow, oh] = opt.split(':').map(Number);
    if (!ow || !oh) continue;
    const diff = Math.abs(ow / oh - target);
    if (diff < bestDiff) { bestDiff = diff; best = opt; }
  }
  return best;
}

/** OpenArt's ref limit for a form: visualReferences.maxItems, or 1 when the
 *  form only takes a single startFrame, or 0 when it takes no pictures. */
export function openartRefLimit(props: Record<string, Record<string, unknown>>): number {
  const vr = props.visualReferences;
  if (vr) {
    const max = Number(vr.maxItems);
    return Number.isFinite(max) && max > 0 ? max : 16;
  }
  return props.startFrame ? 1 : 0;
}

async function generateViaMage(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const notes: string[] = [];
  try {
    // A chat picture names no Mage model: it uses the one saved for the house.
    const model = await resolveMageModel(input.mageModel || getConfig('image_gen.mage_model') || undefined);
    const labeled = await resolveLabeledRefs(input);
    const { refs } = trimRefsForModel(labeled, model.maxRefs);
    if (labeled.length && !model.maxRefs) notes.push(`${model.name} takes no reference pictures, so it painted from the words alone.`);
    else if (refs.length < labeled.length) notes.push(`${model.name} takes ${model.maxRefs} reference picture${model.maxRefs === 1 ? '' : 's'}; ${labeled.length - refs.length} stayed home.`);
    const { apiSize } = resolveSize(input);
    const out = await mageGenerate({ model, prompt: input.prompt, apiSize, refPaths: refs.map((r) => r.path) });
    const download = await fetch(out.url, { signal: AbortSignal.timeout(120_000) });
    if (!download.ok) throw new ImageGenError(`Mage made the picture but it would not download (${download.status}).`);
    const type = download.headers.get('content-type') || '';
    const ext = type.includes('jpeg') ? '.jpg' : type.includes('webp') ? '.webp' : '.png';
    const filename = await newGalleryName(ext);
    const path = join(GALLERY_DIR, filename);
    await fs.writeFile(path, Buffer.from(await download.arrayBuffer()));
    if (out.gemsCharged !== undefined) notes.push(`${out.gemsCharged} Gems.`);
    return { filename, path, backend: 'mage', model: `${model.architecture}:${out.modelId}`, durationMs: Date.now() - start, costUsd: 0, ...(notes.length ? { notes } : {}) };
  } catch (e) {
    if (e instanceof MageError) throw new ImageGenError(e.message);
    throw e;
  }
}

async function generateViaOpenArt(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const settings = getImageGenSettings();
  const model = input.openartModel || settings.openartModel;
  const notes: string[] = [];
  // The live catalog decides what a model can do; the old hint sets are only
  // for when OpenArt's list can't be read. Any model id OpenArt offers is
  // accepted, not just the ones typed in July.
  const catalog = await getOpenArtCatalog(openartCall).catch(() => null);
  const live = catalog && !catalog.stale ? catalog.models.find((m) => m.id === model) : undefined;
  const media: 'image' | 'video' = input.openartMedia
    || (live ? (live.media.includes('image') ? 'image' : 'video') : (OPENART_VIDEO_ONLY.has(model) ? 'video' : 'image'));
  // A video model needs one distinct element per selected subject, not two
  // alternate portraits of the same subject. Sending both drawer images made
  // Seedance treat one person as two visual elements (and sometimes reject
  // visualRef outright); it also let I2V models choose the weaker likeness as
  // their opening frame.
  let labeled = await resolveLabeledRefs(input, media === 'video' ? 1 : MAX_REFS_PER_SUBJECT);
  const available = catalogModes(catalog, model, media);
  let mode: string;
  if (available) {
    if (!available.size) throw new ImageGenError(`${live?.name ?? model} doesn't make ${media === 'video' ? 'video' : 'pictures'}.`);
    const picked = pickOpenArtMode(available, media, labeled.length > 0, input.openartMode);
    if (!picked) {
      throw new ImageGenError(`${live?.name ?? model} needs a picture to start from — pick a reference subject or add one.`);
    }
    mode = picked;
  } else {
    if (OPENART_I2V_ONLY.has(model) && labeled.length === 0) {
      throw new ImageGenError(`${model} is image-to-video only — select at least one reference subject.`);
    }
    mode = input.openartMode && labeled.length > 0 ? input.openartMode : openartModeFromHints(media, model, labeled.length > 0);
  }
  const { apiSize } = resolveSize(input);

  // Ask the form what this model/mode takes before uploading anything, so
  // pictures past the model's limit are never sent.
  const form = parseFirstJson(await openartCall('openart_model_form_get', { model, mode }));
  const { props, required } = collectFormProps(form, mode);
  const clip = media === 'video'
    ? clipParams(props, { seconds: input.clipSeconds, quality: input.clipQuality }, live?.name ?? model)
    : { params: {} };
  if ('error' in clip) throw new ImageGenError(clip.error);
  if (labeled.length) {
    const limit = openartRefLimit(props);
    if (input.refsRequired && labeled.length > limit) {
      throw new ImageGenError(`${live?.name ?? model} takes ${limit === 0 ? 'no' : `up to ${limit}`} picture${limit === 1 ? '' : 's'} here, and this needs all ${labeled.length}. Pick Codex or an OpenArt model that takes more pictures.`);
    }
    if (limit === 0) {
      notes.push(`${live?.name ?? model} doesn't take reference pictures in this mode, so they were left out.`);
      labeled = [];
    } else {
      // A start-frame-only form animates one picture: a person (or the
      // Animate-this picture) beats the world picture for that seat.
      if (!props.visualReferences && props.startFrame && labeled.some((r) => r.role !== 'world')) {
        if (labeled.some((r) => r.role === 'world')) {
          const n = labeled.filter((r) => r.role === 'world').length;
          notes.push(`This model starts from one picture, so the setting picture${n === 1 ? ' was' : 's were'} left out.`);
        }
        labeled = labeled.filter((r) => r.role !== 'world');
      }
      const trimmed = trimRefsForModel(labeled, limit);
      if (trimmed.dropped > 0) {
        notes.push(`${live?.name ?? model} takes up to ${limit} picture${limit === 1 ? '' : 's'}; ${trimmed.dropped} ${trimmed.dropped === 1 ? 'was' : 'were'} left out.`);
      }
      labeled = trimmed.refs;
    }
  }

  // Upload each reference ourselves: sign, PUT the bytes, keep the handle.
  const visualReferences: Array<Record<string, unknown>> = [];
  for (const ref of labeled) {
    const bytes = await fs.readFile(ref.path);
    const ct = contentTypeFor(ref.path);
    const sign = parseFirstJson(await openartCall('openart_upload_sign', {
      mediaType: 'image', size: bytes.length, contentType: ct, purpose: `create-${media}`,
    })) as { uploadId?: string; signURL?: string; accessURL?: string } | null;
    if (!sign?.signURL || !sign.uploadId) throw new ImageGenError('OpenArt upload_sign returned no signed URL.');
    const put = await fetch(sign.signURL, {
      method: 'PUT',
      headers: { 'Content-Type': ct },
      body: bytes,
      signal: AbortSignal.timeout(300_000),
    });
    if (!put.ok) throw new ImageGenError(`OpenArt reference upload failed (${put.status}).`);
    // Labels are words the model reads: the drawer's name for a person
    // ("Companion A"), "background setting or prop" for a setting picture.
    let visualReference: Record<string, unknown> = {
      type: 'image', id: sign.uploadId, url: sign.accessURL,
      label: ref.label,
    };
    // Element-video adapters (notably Seedance and Kling) validate the source
    // dimensions and file size even though some published schemas do not mark
    // metadata required. Ask OpenArt to probe the completed upload and use its
    // canonical reference object. I2V startFrame is narrowed back to four
    // fields below because Grok explicitly forbids metadata there.
    if (media === 'video') {
      let probed: Record<string, unknown> | null = null;
      for (let attempt = 0; attempt < 5 && !probed; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 1_000));
        try {
          const metadata = parseFirstJson(await openartCall('openart_upload_metadata_get', {
            mediaType: 'image', mediaUrl: sign.accessURL,
            uploadId: sign.uploadId, label: ref.label,
          }));
          const candidate = metadata?.visualReference;
          if (candidate && typeof candidate === 'object') probed = candidate as Record<string, unknown>;
        } catch { /* the freshly uploaded asset may still be processing */ }
      }
      if (!probed) throw new ImageGenError('OpenArt could not read the uploaded reference metadata.');
      visualReference = probed;
    }
    visualReferences.push(visualReference);
  }

  // Fill the form deterministically.
  const params: Record<string, unknown> = { prompt: input.prompt, ...clip.params };
  if (props.imageCount) params.imageCount = 1;
  if (props.videoCount) params.videoCount = 1;
  if (props.aspectRatio) params.aspectRatio = closestAspect(props.aspectRatio.enum, apiSize);
  if (props.visualReferences) {
    if (visualReferences.length) params.visualReferences = visualReferences;
    else if (required.has('visualReferences')) params.visualReferences = [];
  }
  // image2video forms take a single startFrame object with a strict shape
  // ({type,id,url,label} only — additionalProperties:false rejects extras).
  if (props.startFrame && visualReferences.length) {
    const first = visualReferences[0];
    params.startFrame = { type: 'image', id: first.id, url: first.url, label: 'start frame' };
  }
  const formDefaults = (form?.defaults ?? {}) as Record<string, unknown>;
  for (const [name, schema] of Object.entries(props)) {
    if (name in params || !required.has(name)) continue;
    if ('default' in schema) params[name] = schema.default;
    else if (name in formDefaults) params[name] = formDefaults[name];
    else if ('const' in schema) params[name] = schema.const;
    else if (Array.isArray(schema.enum) && schema.enum.length) params[name] = schema.enum[0];
  }

  const timeoutMs = media === 'video' ? clipWaitMs(params.duration) : 480_000;
  const genText = await openartCall(
    media === 'video' ? 'openart_generate_video' : 'openart_generate_image',
    { model, mode, params },
  );
  const gen = parseFirstJson(genText) as { status?: string; historyId?: string; error?: string } | null;
  if (!gen?.historyId || gen.historyId === 'submit-failed' || gen.status === 'FAILED') {
    throw new ImageGenError(`OpenArt rejected the generation: ${gen?.error || genText.slice(0, 300)}`);
  }
  noteProviderRun({ provider: 'openart', runId: gen.historyId });

  interface WaitStatus { status?: string; error?: string; resources?: Array<{ url?: string }> }
  let done: WaitStatus | null = null;
  let blanks = 0;
  while (Date.now() - start < timeoutMs) {
    const w = parseFirstJson(await openartWaitCall(
      openartCall, (ms) => new Promise((r) => setTimeout(r, ms)), gen.historyId,
    )) as WaitStatus | null;
    if (!w) {
      if (++blanks >= 3) throw new ImageGenError('OpenArt stopped returning parseable status.');
      continue;
    }
    blanks = 0;
    if (w.status === 'COMPLETED') { done = w; break; }
    if (w.status === 'FAILED' || w.status === 'CANCELLED') {
      throw new ImageGenError(`OpenArt generation ${w.status.toLowerCase()}: ${w.error || 'no reason given'}`);
    }
  }
  if (!done) throw new ImageGenError(`OpenArt generation timed out (${Math.round(timeoutMs / 60000)} min). It may still finish in your OpenArt library (run ${gen.historyId}), so check there before running it again.`);
  const url = done.resources?.[0]?.url;
  if (!url) throw new ImageGenError('OpenArt finished but returned no resource URL.');

  const resp = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!resp.ok) throw new ImageGenError(`Could not download OpenArt result (${resp.status}).`);
  const buf = Buffer.from(await resp.arrayBuffer());

  const urlExt = extname(new URL(url).pathname).toLowerCase();
  const ext = (media === 'video')
    ? (VIDEO_EXTS.has(urlExt) ? urlExt : '.mp4')
    : (IMAGE_EXTS.has(urlExt) ? urlExt : '.png');
  const filename = await newGalleryName(ext, media === 'video' ? 'vid' : 'img');
  const dest = join(GALLERY_DIR, filename);
  await fs.writeFile(dest, buf);

  return {
    filename,
    path: dest,
    backend: 'openart',
    model,
    mediaType: media,
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(notes.length ? { notes } : {}),
  };
}

function estimateOpenAiCost(size: string): number {
  if (size === '1024x1024') return 0.07;
  return 0.1;
}

function openAiAcceptedSize(requested: string): '1024x1024' | '1024x1536' | '1536x1024' {
  const [width, height] = requested.split('x').map(Number);
  if (!width || !height || Math.abs(width / height - 1) < 0.18) return '1024x1024';
  return width > height ? '1536x1024' : '1024x1536';
}

async function generateViaOpenAi(input: GenerateInput): Promise<GenerateResult> {
  const start = Date.now();
  const key = getConfig('image_gen.openai_api_key');
  if (!key) throw new ImageGenError('OpenAI backend selected but no API key is set in Studio settings.');
  const settings = getImageGenSettings();
  const model = input.openaiModel || settings.openaiModel;
  const { quality } = settings;
  const { apiSize: requestedSize } = resolveSize(input);
  const apiSize = openAiAcceptedSize(requestedSize);
  const refs = await resolveAllRefs(input);

  let b64: string | undefined;
  if (refs.length > 0) {
    const form = new FormData();
    form.set('model', model);
    form.set('prompt', input.prompt);
    form.set('size', apiSize);
    if (quality !== 'auto') form.set('quality', quality);
    for (const r of refs.slice(0, 4)) {
      const buf = await fs.readFile(r);
      form.append('image[]', new Blob([buf]), basename(r));
    }
    const resp = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(180_000),
    });
    const data = (await resp.json()) as { data?: Array<{ b64_json?: string }>; error?: { message?: string } };
    if (!resp.ok) throw new ImageGenError(`OpenAI edits failed: ${data.error?.message || resp.status}`);
    b64 = data.data?.[0]?.b64_json;
  } else {
    const genBody: Record<string, unknown> = { model, prompt: input.prompt, size: apiSize, n: 1 };
    if (quality !== 'auto') genBody.quality = quality;
    const resp = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(genBody),
      signal: AbortSignal.timeout(180_000),
    });
    const data = (await resp.json()) as { data?: Array<{ b64_json?: string }>; error?: { message?: string } };
    if (!resp.ok) throw new ImageGenError(`OpenAI generation failed: ${data.error?.message || resp.status}`);
    b64 = data.data?.[0]?.b64_json;
  }

  if (!b64) throw new ImageGenError('OpenAI returned no image data.');
  const filename = await newGalleryName();
  const dest = join(GALLERY_DIR, filename);
  await fs.writeFile(dest, Buffer.from(b64, 'base64'));

  return {
    filename,
    path: dest,
    backend: 'openai',
    model,
    durationMs: Date.now() - start,
    costUsd: estimateOpenAiCost(apiSize),
  };
}

async function generateViaCloudflare(input: GenerateInput): Promise<GenerateResult> {
  const endpoint = getConfig('image_gen.cloudflare_endpoint') || process.env.IMAGEGEN_MCP_ENDPOINT;
  if (!endpoint) throw new ImageGenError('Cloudflare Flux is not configured. Set image_gen.cloudflare_endpoint (ImageGenMCP).');
  const token = getConfig('image_gen.cloudflare_token') || process.env.IMAGEGEN_MCP_TOKEN;
  const model = input.cloudflareModel || getConfig('image_gen.cloudflare_model') || '@cf/black-forest-labs/flux-1-schnell';
  const { apiSize } = resolveSize(input);
  const [width, height] = apiSize.split('x').map(Number);
  const start = Date.now();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ prompt: input.prompt, model, width, height }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    throw new ImageGenError(`Cloudflare Flux request failed: ${errMessage(error)}`);
  }
  if (!response.ok) throw new ImageGenError(`Cloudflare Flux failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  const type = response.headers.get('content-type') || '';
  let bytes: Buffer;
  if (type.startsWith('image/')) bytes = Buffer.from(await response.arrayBuffer());
  else {
    const data = await response.json() as { image?: string; b64_json?: string; url?: string; result?: { image?: string } };
    const encoded = data.image || data.b64_json || data.result?.image;
    if (encoded) bytes = Buffer.from(encoded.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
    else if (data.url) {
      const download = await fetch(data.url, { signal: AbortSignal.timeout(60_000) });
      if (!download.ok) throw new ImageGenError(`Cloudflare Flux download failed (${download.status}).`);
      bytes = Buffer.from(await download.arrayBuffer());
    } else throw new ImageGenError('Cloudflare Flux returned no image data.');
  }
  const filename = await newGalleryName();
  const path = join(GALLERY_DIR, filename);
  await fs.writeFile(path, bytes);
  return { filename, path, backend: 'cloudflare', model, durationMs: Date.now() - start, costUsd: 0 };
}

export async function generateImage(input: GenerateInput): Promise<GenerateResult> {
  const settings = getImageGenSettings();
  if (!settings.enabled) {
    throw new ImageGenError('Image generation is switched off. Turn it on in Studio Settings.');
  }
  if (!input.prompt || !input.prompt.trim()) {
    throw new ImageGenError('A prompt is required to generate an image.');
  }

  const effectiveBackend = input.backend || settings.backend;
  if (effectiveBackend === 'openai' && settings.monthlyBudgetUsd > 0) {
    const spent = await monthlySpendUsd();
    if (spent >= settings.monthlyBudgetUsd) {
      throw new ImageGenError(
        `Monthly image budget reached ($${spent.toFixed(2)} / $${settings.monthlyBudgetUsd.toFixed(2)}). Raise it in Studio settings or switch to the free Codex backend.`,
      );
    }
  }

  if (effectiveBackend === 'openai') {
    const result = await generateViaOpenAi(input);
    if (input.recordSpend !== false) recordOpenAiImageSpend(result);
    return result;
  }
  if (effectiveBackend === 'cloudflare') return generateViaCloudflare(input);
  if (effectiveBackend === 'mage') return generateViaMage(input);
  if (effectiveBackend === 'antigravity') {
    return generateViaAntigravity(input);
  }
  if (effectiveBackend === 'openart') {
    return generateViaOpenArt(input);
  }
  if (effectiveBackend !== 'codex') throw new ImageGenError(`Provider ${effectiveBackend} is not configured or supported.`);
  try {
    return await generateViaCodex(input);
  } catch (error) {
    if (!(error instanceof ImageGenError) || !error.message.startsWith('SAFETY_REFUSED:')) throw error;
    if (!input.refsRequired && ((input.subjects?.length ?? 0) || (input.extraRefs?.length ?? 0) || (input.oneOffRefs?.length ?? 0) || (input.styleRefs?.length ?? 0) || (input.galleryRefs?.length ?? 0) || input.world || (input.settings?.length ?? 0))) {
      console.warn('[image-gen] safety-refused with refs — retrying once without reference images');
      try { return await generateViaCodex({ ...input, subjects: undefined, extraRefs: undefined, oneOffRefs: undefined, styleRefs: undefined, galleryRefs: undefined, world: undefined, settings: undefined }); }
      catch (retryError) { throw stripSafetyPrefix(retryError); }
    }
    throw stripSafetyPrefix(error);
  }
}

function stripSafetyPrefix(error: unknown): unknown {
  return error instanceof ImageGenError && error.message.startsWith('SAFETY_REFUSED: ')
    ? new ImageGenError(error.message.slice('SAFETY_REFUSED: '.length))
    : error;
}

export function monthlyImageSpendUsd(): Promise<number> {
  return monthlySpendUsd();
}

/**
 * One usage row per paid OpenAI picture, tagged runtime='image-gen' so the
 * monthly budget can find it. (The old query asked for an `engine` column
 * usage_events never had, and Studio never wrote a row at all, so the cap
 * never tripped and Spent read $0.00.)
 */
export function recordOpenAiImageSpend(
  result: Pick<GenerateResult, 'model' | 'costUsd' | 'durationMs'>,
  where: { threadId?: string | null; messageId?: string | null } = {},
): void {
  if (!(result.costUsd > 0)) return;
  try {
    recordUsageEvent({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      threadId: where.threadId ?? null,
      messageId: where.messageId ?? null,
      mode: 'interactive',
      model: result.model,
      inputTokens: 0,
      outputTokens: 0,
      toolCalls: [{ name: 'generate_image', count: 1 }],
      costUsd: result.costUsd,
      durationMs: result.durationMs,
      provider: 'openai',
      runtime: IMAGE_GEN_ENGINE,
    });
  } catch (err) {
    console.warn('[image-gen] could not record picture spend:', errMessage(err));
  }
}

async function monthlySpendUsd(): Promise<number> {
  try {
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const row = getDb()
      .prepare(
        `SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM usage_events
         WHERE runtime = ? AND created_at >= ?`,
      )
      .get(IMAGE_GEN_ENGINE, monthStart.toISOString()) as { spent: number } | undefined;
    return row?.spent ?? 0;
  } catch (err) {
    console.warn('[image-gen] could not read this month\'s picture spend:', errMessage(err));
    return 0;
  }
}

// ─── Async Job Pattern ───────────────────────────────────────────────
// Jobs are persisted so leaving Studio never loses the status. A server restart
// does not silently re-run a paid/slow request: incomplete jobs are marked
// interrupted and shown honestly to the phone instead.

export interface ImageJob {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input: GenerateInput;
  result?: GenerateResult;
  error?: string;
  createdAt: number;
  completedAt?: number;
  /** The provider's own id for the run, once it has started one (OpenArt's
   *  historyId). Kept so a job cut off by a restart can say where to look. */
  providerRef?: { provider: 'openart'; runId: string };
}

const jobs = new Map<string, ImageJob>();
/** The Studio job whose run is executing, so the provider code can note its run id. */
const currentJob = new AsyncLocalStorage<ImageJob>();

/** Called by provider code once the provider has accepted a run: the job (if
 *  this runs inside one) keeps the run id, saved to disk straight away. */
export function noteProviderRun(ref: { provider: 'openart'; runId: string }): void {
  const job = currentJob.getStore();
  if (!job) return;
  job.providerRef = ref;
  persistJobs();
}

/** What a job cut off by a restart says. With a run id it says where the
 *  picture may still turn up, so it is not paid for twice. */
export function restartedJobError(job: Pick<ImageJob, 'providerRef'>): string {
  if (job.providerRef?.provider === 'openart') {
    return `The server restarted while OpenArt was still working on this (run ${job.providerRef.runId}). It may still finish in your OpenArt library, so check there before running it again.`;
  }
  return 'The server restarted before this image finished. Please run it again.';
}
let generationQueue: Promise<void> = Promise.resolve();

function persistJobs(): void {
  try {
    writeFileSync(JOBS_FILE, JSON.stringify([...jobs.values()], null, 2));
  } catch (error) {
    console.warn('[image-gen] could not persist job status:', error);
  }
}

function restoreJobs(): void {
  try {
    if (!existsSync(JOBS_FILE)) return;
    const saved = JSON.parse(readFileSync(JOBS_FILE, 'utf8')) as ImageJob[];
    for (const item of saved) {
      if (!item?.id || !item.status) continue;
      if (item.status === 'pending' || item.status === 'running') {
        item.status = 'failed';
        item.error = restartedJobError(item);
        item.completedAt = Date.now();
      }
      jobs.set(item.id, item);
    }
    persistJobs();
  } catch (error) {
    console.warn('[image-gen] could not restore job status:', error);
  }
}
restoreJobs();

// Cleanup old finished jobs after 24 hours. Active work is always retained.
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
export function pruneFinishedJobs(now = Date.now()): void {
  const cutoff = now - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (job.status !== 'pending' && job.status !== 'running' && (job.completedAt ?? job.createdAt) < cutoff) jobs.delete(id);
  }
  persistJobs();
}
setInterval(() => pruneFinishedJobs(), 60_000).unref();

export function getJobStatus(id: string): ImageJob | undefined {
  return jobs.get(id);
}

export function listImageJobs(): ImageJob[] {
  return [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function startGenerateJob(input: GenerateInput, onComplete?: (result: GenerateResult) => Promise<void> | void): string {
  const settings = getImageGenSettings();
  if (!settings.enabled) throw new ImageGenError('Image generation is switched off. Turn it on in Studio Settings.');
  if (!input.prompt || !input.prompt.trim()) throw new ImageGenError('A prompt is required to generate an image.');
  return startStudioJob(input, () => generateImage(input), onComplete);
}

/** Put any Studio run in the one queue and the one job list the tray and the
 *  Studio already watch. `input` is what the job list shows; `run` does the
 *  work. Sound jobs come in here too, so only one thing runs at a time. */
export function startStudioJob(
  input: GenerateInput,
  run: () => Promise<GenerateResult>,
  onComplete?: (result: GenerateResult) => Promise<void> | void,
): string {
  const id = `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const job: ImageJob = { id, status: 'pending', input, createdAt: Date.now() };
  jobs.set(id, job);
  persistJobs();

  // One Studio image at a time: chat remains free, and Studio cannot pile up
  // competing Codex processes behind the user's back.
  generationQueue = generationQueue.catch(() => undefined).then(async () => {
    job.status = 'running';
    persistJobs();
    try {
      const result = await currentJob.run(job, run);
      try {
        await onComplete?.(result);
      } catch (error) {
        // The image exists even if its gallery index write hiccups. Never turn
        // a successful render into a fake failure because its filing failed.
        console.warn('[image-gen] gallery metadata write failed:', error);
      }
      job.status = 'completed';
      job.result = result;
    } catch (err) {
      job.status = 'failed';
      job.error = errMessage(err);
    } finally {
      job.completedAt = Date.now();
      persistJobs();
    }
  });

  return id;
}
