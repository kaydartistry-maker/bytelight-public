// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Studio's Sound side.
 *
 * Built on what Studio already has, not beside it: OpenArt goes through the
 * same signed-in MCP caller as pictures (image-gen.ts openartCall), every run
 * goes through the same job queue and job list (startStudioJob), and every
 * file lands in the same gallery and index (recordGalleryMeta).
 *
 * This file holds the OpenArt text rooms: Song (text-to-song), Music
 * (text-to-music) and Effects on OpenArt (text-to-sfx). Prices come from
 * OpenArt's free form check (openart_tool_form_get with params), which never
 * charges.
 */

import { promises as fs, existsSync } from 'fs';
import { basename, extname, join } from 'path';
import {
  GALLERY_DIR,
  ImageGenError,
  galleryMediaType,
  getGalleryMeta,
  newGalleryName,
  openartCall,
  noteProviderRun,
  openartWaitCall,
  parseFirstJson,
  recordGalleryMeta,
  startStudioJob,
  type GalleryMeta,
  type GenerateResult,
  type SoundRoom,
  type SoundSetup,
} from './image-gen.js';
import { cleanMusicPlan, makeChange, makeElevenEffect, makeElevenMusic, makeSay, MUSIC_MAX_PROMPT, STUDIO_VOICE_PREFIX } from './studio-sound-elevenlabs.js';
import { LAB_ROOMS, makeLab, MAX_LYRICS } from './studio-sound-lab.js';
import { checkDialogue, makeDialogue, MAX_DIALOGUE_CHARS, MAX_DIALOGUE_LINES } from './studio-sound-voices.js';

// ─── Seams for tests ─────────────────────────────────────────────────

export type SoundOpenArtCaller = (name: string, args: Record<string, unknown>, opts?: { timeoutMs?: number }) => Promise<string>;

interface SoundDeps {
  call: SoundOpenArtCaller;
  fetch: typeof fetch;
  /** Waits between status checks. Tests make it instant. */
  sleep: (ms: number) => Promise<void>;
  /** Writes one finished file into the gallery and files its card; returns
   *  its gallery name. Tests keep it in memory. */
  store: (ending: string, prefix: string, bytes: Buffer, meta: GalleryMeta) => Promise<string>;
  /** Looks up one gallery video (size, time, folder) without reading it;
   *  read() fetches the bytes only when an upload is needed. Tests hand in bytes. */
  source: (filename: string) => Promise<GalleryVideoSource>;
  /** Sends bytes to OpenArt's signed upload address. */
  put: (url: string, contentType: string, bytes: Buffer) => Promise<{ ok: boolean; status: number }>;
}

export interface GalleryVideoSource {
  size: number;
  folderId?: string;
  stamp: string;
  read: () => Promise<Buffer>;
}

async function readGalleryVideo(filename: string): Promise<GalleryVideoSource> {
  const name = basename(filename);
  const path = join(GALLERY_DIR, name);
  if (name !== filename || galleryMediaType(name) !== 'video' || !existsSync(path)) {
    throw new ImageGenError('Pick a video from the Studio gallery first.');
  }
  const [stat, meta] = await Promise.all([fs.stat(path), getGalleryMeta(name)]);
  return { size: stat.size, folderId: meta?.folderId, stamp: `${stat.size}:${stat.mtimeMs}`, read: () => fs.readFile(path) };
}

async function putBytes(url: string, contentType: string, bytes: Buffer): Promise<{ ok: boolean; status: number }> {
  const resp = await fetch(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(600_000) });
  return { ok: resp.ok, status: resp.status };
}

async function storeInGallery(ending: string, prefix: string, bytes: Buffer, meta: GalleryMeta): Promise<string> {
  const filename = await newGalleryName(ending, prefix);
  await fs.writeFile(join(GALLERY_DIR, filename), bytes);
  await recordGalleryMeta(filename, meta);
  return filename;
}

const realDeps: SoundDeps = {
  call: openartCall,
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  store: storeInGallery,
  source: readGalleryVideo,
  put: putBytes,
};
let deps: SoundDeps = realDeps;

/** Tests hand in fake OpenArt and fake downloads. Null restores the house's own. */
export function setSoundDeps(next: Partial<SoundDeps> | null): void {
  deps = next ? { ...realDeps, ...next } : realDeps;
}

/** The house's OpenArt seams, for Audition's samples (tests make them fake). */
export function soundDeps(): SoundDeps {
  return deps;
}

/** The gallery writer the ElevenLabs rooms share with the OpenArt ones. */
export function soundStore(): SoundDeps['store'] {
  return deps.store;
}

// ─── What each room sends ────────────────────────────────────────────

/** The OpenArt text tool behind each text room. */
export const OPENART_TEXT_TOOLS: Partial<Record<SoundRoom, string>> = {
  song: 'text-to-song',
  music: 'text-to-music',
  effects: 'text-to-sfx',
};

/** Length limits from each tool's form (seconds) and its default. */
const LENGTHS: Record<string, { min: number; max: number; fallback: number; whole: boolean }> = {
  'text-to-song': { min: 10, max: 360, fallback: 60, whole: true },
  'text-to-music': { min: 5, max: 360, fallback: 60, whole: true },
  'text-to-sfx': { min: 0.5, max: 180, fallback: 8, whole: false },
};

const MAX_PROMPT = 1800;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function text(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim();
  return t ? t : undefined;
}

/** A Sound setup from the phone, checked. Returns words for her on a bad one. */
export function parseSoundSetup(raw: unknown): SoundSetup | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'Nothing to make: the room sent no settings.' };
  const r = raw as Record<string, unknown>;
  const room = r.room as SoundRoom;
  if (![...['song', 'music', 'effects', 'video', 'say', 'change', 'dialogue'], ...LAB_ROOMS].includes(room)) return { error: 'That Sound room does not exist.' };
  if (LAB_ROOMS.includes(room)) return parseLabSetup(room, r);
  const engine = r.engine === 'elevenlabs' ? 'elevenlabs' : 'openart';
  const setup: SoundSetup = { room, engine };
  const elevenMusic = engine === 'elevenlabs' && (room === 'song' || room === 'music');
  const prompt = text(r.prompt);
  if (prompt) setup.prompt = prompt.slice(0, elevenMusic ? MUSIC_MAX_PROMPT : MAX_PROMPT);
  if (elevenMusic) {
    const plan = cleanMusicPlan(r.plan);
    if (plan) setup.plan = plan;
  }
  if (room === 'song' && !elevenMusic) {
    const lyrics = text(r.lyrics);
    if (lyrics) setup.lyrics = lyrics.slice(0, MAX_PROMPT);
  }
  if (Number.isFinite(Number(r.duration)) && r.duration !== null && r.duration !== '') setup.duration = Number(r.duration);
  if (!elevenMusic && Number.isFinite(Number(r.variants)) && r.variants !== null && r.variants !== '') setup.variants = clamp(Math.round(Number(r.variants)), 1, 3);
  if (room === 'video') {
    if (r.videoKind === 'sound' || r.videoKind === 'music' || r.videoKind === 'sfx' || r.videoKind === 'dub') setup.videoKind = r.videoKind;
    const src = text(r.sourceVideo);
    if (src) setup.sourceVideo = src;
    if (setup.videoKind === 'dub') {
      // Dub takes only the video, its languages and lip sync.
      const known = new Set(DUB_LANGUAGES.map((l) => l.code));
      const langs = Array.isArray(r.languages) ? [...new Set(r.languages.filter((x): x is string => typeof x === 'string' && known.has(x)))] : [];
      const dub: SoundSetup = { room, engine: 'openart', videoKind: 'dub', ...(src ? { sourceVideo: src } : {}) };
      if (langs.length) dub.languages = langs;
      if (r.lipsync === false) dub.lipsync = false;
      return dub;
    }
    if (setup.videoKind) {
      const timing = cleanSegments(r.segments, setup.videoKind);
      if (timing.error) return { error: timing.error };
      if (timing.segments) setup.segments = timing.segments;
    }
    const sfx = text(r.sfxPrompt);
    if (sfx && setup.videoKind === 'sound') setup.sfxPrompt = sfx.slice(0, MAX_PROMPT);
  }
  const voice = text(r.voice);
  if (voice && (room === 'say' || room === 'change')) setup.voice = voiceName(voice);
  if (room === 'dialogue') {
    setup.engine = 'elevenlabs';
    const lines = cleanDialogueLines(r.lines);
    if (lines.length) setup.lines = lines;
  }
  const recording = text(r.recording);
  if (recording && room === 'change') setup.recording = recording;
  const openartFormat = room === 'music' || room === 'video' || (room === 'effects' && engine === 'openart');
  if (openartFormat && (r.format === 'wav' || r.format === 'm4a' || r.format === 'mp3')) setup.format = r.format;
  if (room === 'effects' && engine === 'elevenlabs') {
    if (r.loop === true) setup.loop = true;
    const inf = Number(r.influence);
    if (r.influence !== undefined && r.influence !== null && r.influence !== '' && Number.isFinite(inf)) setup.influence = clamp(Math.round(inf * 100) / 100, 0, 1);
  }
  if (room === 'change') {
    if (r.changeMode === 'singing' || r.changeMode === 'speech') setup.changeMode = r.changeMode;
    const pitch = Number(r.pitch);
    if (r.pitch !== undefined && r.pitch !== null && r.pitch !== '' && Number.isFinite(pitch)) setup.pitch = clamp(Math.round(pitch), -24, 24);
    if (r.denoise === true) setup.denoise = true;
  }
  if (room === 'video' && setup.videoKind !== 'sfx' && r.keepSpeech === false) setup.keepSpeech = false;
  return setup;
}

/** A chat voice goes by its lower-case name; a Studio voice keeps its id as it is. */
function voiceName(voice: string): string {
  return voice.startsWith(STUDIO_VOICE_PREFIX) ? voice : voice.toLowerCase();
}

/** Dialogue's lines: each with a voice and words, empty ones dropped. */
export function cleanDialogueLines(raw: unknown): Array<{ voice: string; text: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ voice: string; text: string }> = [];
  for (const l of raw.slice(0, MAX_DIALOGUE_LINES)) {
    if (!l || typeof l !== 'object') continue;
    const voice = text((l as { voice?: unknown }).voice);
    const words = text((l as { text?: unknown }).text);
    if (voice && words) out.push({ voice: voiceName(voice), text: words.slice(0, MAX_DIALOGUE_CHARS) });
  }
  return out;
}

/** Audio Lab's setups: ElevenLabs only, a Library file or an upload, and
 *  for Split a song how many parts, for Time lyrics the words. */
function parseLabSetup(room: SoundRoom, r: Record<string, unknown>): SoundSetup {
  const setup: SoundSetup = { room, engine: 'elevenlabs' };
  const source = text(r.source);
  const recording = text(r.recording);
  if (source) setup.source = basename(source);
  else if (recording) setup.recording = recording;
  if (room === 'split') setup.stems = r.stems === 6 || r.stems === '6' ? 6 : 2;
  if (room === 'align') {
    const words = typeof r.lyrics === 'string' ? r.lyrics.trim() : '';
    if (words) setup.lyrics = words.slice(0, MAX_LYRICS);
  }
  return setup;
}

/** The OpenArt tool and params for a text room, filled to its form's limits. */
export function openartTextCall(setup: SoundSetup): { tool: string; params: Record<string, unknown> } {
  const tool = OPENART_TEXT_TOOLS[setup.room];
  if (!tool || (setup.room === 'effects' && setup.engine !== 'openart')) {
    throw new ImageGenError('That room does not run on OpenArt.');
  }
  if (!setup.prompt) throw new ImageGenError(setup.room === 'effects' ? 'Say what the sound is first.' : `Describe the ${setup.room} first.`);
  const len = LENGTHS[tool];
  const asked = setup.duration ?? len.fallback;
  const duration = clamp(len.whole ? Math.round(asked) : Math.round(asked * 10) / 10, len.min, len.max);
  const params: Record<string, unknown> = { prompt: setup.prompt, duration, variants: setup.variants ?? 1 };
  if (tool === 'text-to-song' && setup.lyrics) params.lyrics = setup.lyrics;
  if (tool !== 'text-to-song' && setup.format && setup.format !== 'mp3') params.outputFormat = setup.format;
  return { tool, params };
}

// ─── Price, before anything runs ─────────────────────────────────────

export interface SoundPrice {
  engine: 'openart';
  credits: number | null;
  balance: number | null;
  affordable: boolean | null;
  /** The settings the price is for, as OpenArt read them. */
  config: Record<string, unknown> | null;
  /** OpenArt's words when the settings would be refused. */
  issues?: string[];
  upgradeUrl?: string;
}

/** OpenArt's own price for these exact settings. Free: never charges. */
export async function priceOpenArtSound(tool: string, params: Record<string, unknown>): Promise<SoundPrice> {
  const answer = parseFirstJson(await deps.call('openart_tool_form_get', { tool, params }, { timeoutMs: 30_000 }));
  const check = (answer?.check ?? null) as Record<string, unknown> | null;
  const issues = Array.isArray(check?.issues)
    ? (check!.issues as unknown[]).map((i) => (typeof i === 'string' ? i : JSON.stringify(i)))
    : undefined;
  return {
    engine: 'openart',
    credits: typeof check?.totalCredits === 'number' ? check.totalCredits : null,
    balance: typeof answer?.balance === 'number' ? answer.balance : null,
    affordable: typeof check?.affordable === 'boolean' ? check.affordable : null,
    config: (check?.config as Record<string, unknown> | undefined) ?? null,
    ...(issues?.length ? { issues } : {}),
    ...(typeof answer?.upgradeUrl === 'string' ? { upgradeUrl: answer.upgradeUrl } : {}),
  };
}

// ─── Running an OpenArt audio tool ───────────────────────────────────

const AUDIO_TYPES: Record<string, string> = {
  'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav',
  'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.m4a',
};
const VIDEO_TYPES: Record<string, string> = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const AUDIO_ENDINGS = new Set(['.mp3', '.wav', '.m4a']);
const VIDEO_ENDINGS = new Set(['.mp4', '.webm', '.mov']);

export interface OpenArtResource {
  url?: string;
  type?: string;
  mediaType?: string;
  name?: string;
  label?: string;
  role?: string;
  kind?: string;
}

/** Audio or video, from what OpenArt says, else the file's ending. */
export function resourceKind(res: OpenArtResource): 'audio' | 'video' | null {
  const said = String(res.mediaType ?? res.type ?? '').toLowerCase();
  if (said.startsWith('audio')) return 'audio';
  if (said.startsWith('video')) return 'video';
  if (!res.url) return null;
  let ext = '';
  try { ext = extname(new URL(res.url).pathname).toLowerCase(); } catch { return null; }
  if (AUDIO_ENDINGS.has(ext)) return 'audio';
  if (VIDEO_ENDINGS.has(ext)) return 'video';
  return null;
}

/** The ending a downloaded file is saved with. */
export function endingFor(url: string, contentType: string | null, kind: 'audio' | 'video'): string {
  let ext = '';
  try { ext = extname(new URL(url).pathname).toLowerCase(); } catch { /* fall through */ }
  if (kind === 'audio' && AUDIO_ENDINGS.has(ext)) return ext;
  if (kind === 'video' && VIDEO_ENDINGS.has(ext)) return ext;
  const ct = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (kind === 'audio') return AUDIO_TYPES[ct] ?? '.mp3';
  return VIDEO_TYPES[ct] ?? '.mp4';
}

interface WaitStatus { status?: string; error?: string; resources?: OpenArtResource[] }

/** Start one OpenArt audio tool and wait for it. Same waiting as pictures. */
export async function runOpenArtAudioTool(
  tool: string,
  params: Record<string, unknown>,
  timeoutMs = 900_000,
): Promise<OpenArtResource[]> {
  const start = Date.now();
  // Dub is one of OpenArt's video tools; the scoring tools are audio tools.
  const runText = await deps.call(tool === 'dub-video' ? 'openart_run_video_tool' : 'openart_run_audio_tool', { tool, params });
  const run = parseFirstJson(runText) as { historyId?: string; status?: string; error?: string } | null;
  if (!run?.historyId || run.status === 'FAILED') {
    throw new ImageGenError(`OpenArt did not start the ${tool} run: ${run?.error || runText.slice(0, 300)}`);
  }
  noteProviderRun({ provider: 'openart', runId: run.historyId });
  let blanks = 0;
  while (Date.now() - start < timeoutMs) {
    const w = parseFirstJson(await openartWaitCall(deps.call, deps.sleep, run.historyId)) as WaitStatus | null;
    if (!w) {
      if (++blanks >= 3) throw new ImageGenError('OpenArt stopped returning parseable status.');
      await deps.sleep(2_000);
      continue;
    }
    blanks = 0;
    if (w.status === 'COMPLETED') {
      const resources = (w.resources ?? []).filter((r) => typeof r?.url === 'string' && r.url);
      if (!resources.length) throw new ImageGenError('OpenArt finished but returned no file.');
      // The first real runs tell us exactly what each audio tool hands back;
      // keep that in the server log so it can be checked against the plan.
      console.log(`[studio-sound] ${tool} returned ${resources.length} file(s):`, JSON.stringify(resources.map((r) => ({ ...r, url: r.url ? new URL(r.url).pathname : r.url }))));
      return resources;
    }
    if (w.status === 'FAILED' || w.status === 'CANCELLED') {
      throw new ImageGenError(`OpenArt ${tool} ${w.status.toLowerCase()}: ${w.error || 'no reason given'}`);
    }
  }
  throw new ImageGenError(`OpenArt ${tool} timed out (${Math.round(timeoutMs / 60000)} min). It may still finish in your OpenArt library (run ${run.historyId}), so check there before running it again.`);
}

/** Download one OpenArt file into the gallery and file its card. */
export async function saveSoundFile(
  res: OpenArtResource,
  kind: 'audio' | 'video',
  setup: SoundSetup,
  label: string,
  extra: { folderId?: string; track?: string } = {},
): Promise<string> {
  const resp = await deps.fetch(res.url!, { signal: AbortSignal.timeout(300_000) });
  if (!resp.ok) throw new ImageGenError(`Could not download the OpenArt result (${resp.status}).`);
  const buf = Buffer.from(await resp.arrayBuffer());
  return deps.store(endingFor(res.url!, resp.headers.get('content-type'), kind), kind === 'audio' ? 'snd' : 'vid', buf, {
    createdAt: new Date().toISOString(),
    prompt: label,
    model: setup.tool,
    backend: setup.engine,
    ...(extra.folderId ? { folderId: extra.folderId } : {}),
    sound: extra.track ? { ...setup, part: 'track', track: extra.track } : { ...setup, part: kind },
  });
}

/** The words a sound job shows in the queue and the gallery. */
export function soundLabel(setup: SoundSetup): string {
  const named: Record<SoundRoom, string> = {
    song: 'Song', music: 'Music', effects: 'Sound effect', video: 'Sound for a video', say: 'Voice line', change: 'Changed voice',
    clean: 'Clean a voice', split: 'Split a song', transcribe: 'Speech to text', align: 'Time lyrics', dialogue: 'Dialogue',
  };
  if (setup.room === 'dialogue' && setup.lines?.length) return setup.lines[0].text;
  if (LAB_ROOMS.includes(setup.room)) return named[setup.room];
  if (setup.room === 'video' && setup.videoKind === 'dub') return `Dub: ${(setup.languages ?? []).map(dubLanguageName).join(', ') || 'no language yet'}`;
  return setup.prompt || setup.lyrics?.split('\n')[0] || named[setup.room];
}

/** Song, Music, or Effects on OpenArt: one job, every take into the gallery. */
export async function makeOpenArtTextSound(setup: SoundSetup): Promise<GenerateResult> {
  const start = Date.now();
  const { tool, params } = openartTextCall(setup);
  const full: SoundSetup = { ...setup, tool, duration: Number(params.duration), variants: Number(params.variants) };
  const resources = await runOpenArtAudioTool(tool, params);
  const audio = resources.filter((r) => resourceKind(r) !== 'video');
  const files: string[] = [];
  for (const res of audio) files.push(await saveSoundFile(res, 'audio', full, soundLabel(full)));
  if (!files.length) throw new ImageGenError('OpenArt finished but sent back no sound file.');
  return {
    filename: files[0],
    path: join(GALLERY_DIR, files[0]),
    backend: 'openart',
    model: tool,
    mediaType: 'audio',
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(files.length > 1 ? { extraFiles: files.slice(1) } : {}),
  };
}

// ─── Add Sound to a Video ────────────────────────────────────────────

/** The OpenArt tool behind each kind of sound for a video. */
export const OPENART_VIDEO_TOOLS = {
  sound: 'video-to-sound',
  music: 'video-to-music',
  sfx: 'video-to-sfx',
  dub: 'dub-video',
} as const;

/** Dub's languages, OpenArt's codes, the ones she uses first (her pick). */
export const DUB_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: 'pt_br', name: 'Português (Brasil)' }, { code: 'en', name: 'English' }, { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' }, { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português (Portugal)' }, { code: 'es_419', name: 'Español (Latinoamérica)' }, { code: 'de', name: 'Deutsch' },
  { code: 'zh_cn', name: '中文 (简体)' }, { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' }, { code: 'ru', name: 'Русский' },
  { code: 'th', name: 'ไทย' }, { code: 'ar', name: 'العربية' }, { code: 'tr', name: 'Türkçe' }, { code: 'vi', name: 'Tiếng Việt' },
  { code: 'id', name: 'Bahasa Indonesia' }, { code: 'hi', name: 'हिन्दी' }, { code: 'ta', name: 'தமிழ்' }, { code: 'gu', name: 'ગુજરાતી' },
  { code: 'kn', name: 'ಕನ್ನಡ' }, { code: 'ml', name: 'മലയാളം' }, { code: 'pa_in', name: 'ਪੰਜਾਬੀ' }, { code: 'sd_in', name: 'سنڌي' },
];

export function dubLanguageName(code: string): string {
  return DUB_LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

/** OpenArt's limits on Timing rows. */
const MAX_SEGMENTS = 30;
const MAX_SEGMENT_WORDS = 200;
const MUSIC_SECTION_LABELS = ['intro', 'verse', 'pre-chorus', 'chorus', 'bridge', 'break', 'silence', 'outro', 'none'];

/** Timing rows checked to OpenArt's rules. Effects (Music + effects, and
 *  Effects) run back to back from 0, each ending where the next starts;
 *  Music changes from each start, the first at 0, each 5 seconds or more
 *  after the one before. */
export function cleanSegments(raw: unknown, kind: 'sound' | 'music' | 'sfx'): { segments?: NonNullable<SoundSetup['segments']>; error?: string } {
  if (raw === undefined || raw === null) return {};
  if (!Array.isArray(raw)) return { error: 'Timing came in a shape the house could not read.' };
  if (!raw.length) return {};
  if (raw.length > MAX_SEGMENTS) return { error: `Timing takes up to ${MAX_SEGMENTS} rows.` };
  const rows: NonNullable<SoundSetup['segments']> = [];
  let prevEnd = 0;
  let prevStart = -Infinity;
  for (const [i, r] of raw.entries()) {
    const x = (r ?? {}) as { start?: unknown; end?: unknown; prompt?: unknown; label?: unknown };
    const words = typeof x.prompt === 'string' ? x.prompt.trim() : '';
    if (!words) return { error: `Timing row ${i + 1} needs its words.` };
    if (words.length > MAX_SEGMENT_WORDS) return { error: `Timing row ${i + 1} is over ${MAX_SEGMENT_WORDS} characters.` };
    if (kind === 'music') {
      const start = i === 0 ? 0 : Number(x.start);
      if (!Number.isFinite(start)) return { error: `Timing row ${i + 1} needs a time.` };
      if (i > 0 && start < prevStart + 5) return { error: 'Music can change at most every 5 seconds: space the rows 5 seconds apart or more.' };
      const row: { start: number; prompt: string; label?: string } = { start: Math.round(start * 10) / 10, prompt: words };
      if (typeof x.label === 'string' && MUSIC_SECTION_LABELS.includes(x.label) && x.label !== 'none') row.label = x.label;
      rows.push(row);
      prevStart = start;
    } else {
      const end = Number(x.end);
      if (!Number.isFinite(end) || end <= prevEnd) return { error: `Timing row ${i + 1} has to end after ${prevEnd} seconds.` };
      rows.push({ start: prevEnd, end: Math.round(end * 10) / 10, prompt: words });
      prevEnd = Math.round(end * 10) / 10;
    }
  }
  return { segments: rows };
}

const VIDEO_CONTENT_TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };

/** OpenArt's video field takes only these keys (additionalProperties: false). */
const VIDEO_REF_KEYS = ['id', 'label', 'name', 'imageUrl', 'url', 'thumbnailUrl', 'type'];

/** One upload per gallery video (same file, same size and time): the price
 *  check and the run share it, and a second run does not upload again. */
const videoUploads = new Map<string, { stamp: string; ref: Record<string, unknown> }>();

/** Uploads in flight, keyed like the cache (file name + stamp): a price check
 *  or a Make tapped mid-upload waits on the same upload, not a second one. */
const videoUploadsInFlight = new Map<string, Promise<Record<string, unknown>>>();

export function resetVideoUploads(): void {
  videoUploads.clear();
  videoUploadsInFlight.clear();
}

/** Send a Studio gallery video to OpenArt the way Studio sends pictures:
 *  sign, PUT the bytes, ask OpenArt to read it back. */
export async function uploadGalleryVideo(filename: string): Promise<{ ref: Record<string, unknown>; folderId?: string }> {
  const src = await deps.source(filename);
  const hit = videoUploads.get(filename);
  if (hit && hit.stamp === src.stamp) return { ref: hit.ref, folderId: src.folderId };
  const key = `${filename}\u0000${src.stamp}`;
  let pending = videoUploadsInFlight.get(key);
  if (!pending) {
    pending = sendGalleryVideo(filename, src).finally(() => {
      if (videoUploadsInFlight.get(key) === pending) videoUploadsInFlight.delete(key);
    });
    videoUploadsInFlight.set(key, pending);
  }
  return { ref: await pending, folderId: src.folderId };
}

async function sendGalleryVideo(filename: string, src: GalleryVideoSource): Promise<Record<string, unknown>> {
  const bytes = await src.read();
  const contentType = VIDEO_CONTENT_TYPES[extname(filename).toLowerCase()] ?? 'video/mp4';
  const sign = parseFirstJson(await deps.call('openart_upload_sign', {
    mediaType: 'video', size: bytes.length, contentType, filename, purpose: 'create-video',
  })) as { uploadId?: string; signURL?: string; accessURL?: string } | null;
  if (!sign?.signURL || !sign.uploadId || !sign.accessURL) throw new ImageGenError('OpenArt upload_sign returned no signed URL.');
  const put = await deps.put(sign.signURL, contentType, bytes);
  if (!put.ok) throw new ImageGenError(`Sending the video to OpenArt failed (${put.status}).`);
  let probed: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 10 && !probed; attempt++) {
    if (attempt) await deps.sleep(2_000);
    try {
      const metadata = parseFirstJson(await deps.call('openart_upload_metadata_get', {
        mediaType: 'video', mediaUrl: sign.accessURL, uploadId: sign.uploadId, label: filename,
      }));
      const candidate = metadata?.visualReference;
      if (candidate && typeof candidate === 'object') probed = candidate as Record<string, unknown>;
    } catch { /* still processing */ }
  }
  if (!probed) throw new ImageGenError('OpenArt could not read the uploaded video.');
  const ref: Record<string, unknown> = { type: 'video', id: sign.uploadId, url: sign.accessURL, label: filename };
  for (const key of VIDEO_REF_KEYS) {
    if (key !== 'type' && typeof probed[key] === 'string' && probed[key]) ref[key] = probed[key];
  }
  ref.type = 'video';
  // A handle id (upload:<id>) is found by the server and must go without a url.
  if (typeof ref.id === 'string' && /^(upload|resource):/.test(ref.id)) delete ref.url;
  videoUploads.set(filename, { stamp: src.stamp, ref });
  return ref;
}

/** The tool and params for a video room, given the uploaded video. */
export function openartVideoCall(setup: SoundSetup, video: Record<string, unknown>): { tool: string; params: Record<string, unknown> } {
  if (setup.room !== 'video' || !setup.videoKind) throw new ImageGenError('Choose what to add to the video.');
  const tool = OPENART_VIDEO_TOOLS[setup.videoKind];
  if (tool === 'dub-video') {
    if (!setup.languages?.length) throw new ImageGenError('Pick at least one language to dub into.');
    const dub: Record<string, unknown> = { video, targetLanguages: setup.languages };
    if (setup.lipsync === false) dub.lipsync = false;
    return { tool, params: dub };
  }
  const params: Record<string, unknown> = { video, variants: setup.variants ?? 1 };
  if (setup.segments?.length) params.segments = setup.segments;
  if (tool === 'video-to-sound') {
    if (setup.prompt) params.musicPrompt = setup.prompt;
    if (setup.sfxPrompt) params.sfxPrompt = setup.sfxPrompt;
  } else if (setup.prompt) {
    params.prompt = setup.prompt;
  }
  if (tool !== 'video-to-sfx' && setup.keepSpeech === false) params.keepSpeech = false;
  if (setup.format && setup.format !== 'mp3') params.outputFormat = setup.format;
  return { tool, params };
}

/** The name a separate track goes by, from what OpenArt calls it. */
export function trackRole(words: string): string {
  if (/\b(sfx|effects?|foley)\b/i.test(words)) return 'Effects';
  if (/\b(speech|dialog(ue)?|voice|vocals?)\b/i.test(words)) return 'Speech';
  if (/\bmusic\b/i.test(words)) return 'Music';
  return 'Track';
}

/** Of what a video tool hands back: every finished video, the combined
 *  sound, and the separate tracks (music, effects, speech), which are kept
 *  in the take's Tracks drawer rather than as tiles of their own. When
 *  OpenArt does not name its tracks, one sound file is the combined one;
 *  several unnamed ones all go to the drawer, and that is said. */
export function pickVideoKeepers(resources: OpenArtResource[]): {
  videos: OpenArtResource[]; mixes: OpenArtResource[]; tracks: Array<{ res: OpenArtResource; role: string }>; note?: string;
} {
  const videos = resources.filter((r) => resourceKind(r) === 'video');
  const audio = resources.filter((r) => resourceKind(r) !== 'video');
  const words = (r: OpenArtResource) => `${r.name ?? ''} ${r.label ?? ''} ${r.role ?? ''} ${r.kind ?? ''}`;
  const isMix = (r: OpenArtResource) => /\b(mix|combined|full)\b/i.test(words(r));
  const named = audio.filter(isMix);
  if (named.length) {
    return { videos, mixes: named, tracks: audio.filter((r) => !isMix(r)).map((res) => ({ res, role: trackRole(words(res)) })) };
  }
  if (audio.length <= 1) return { videos, mixes: audio, tracks: [] };
  return {
    videos,
    mixes: [],
    tracks: audio.map((res) => ({ res, role: trackRole(words(res)) })),
    note: `OpenArt sent ${audio.length} sound tracks without saying which is the combined one, so all of them are in the take's Tracks drawer.`,
  };
}

/** Add Sound to a Video: upload (or reuse) the video, run, keep the finished
 *  video and the combined sound, filed in the source video's folder. */
export async function makeVideoSound(setup: SoundSetup): Promise<GenerateResult> {
  const start = Date.now();
  if (!setup.sourceVideo) throw new ImageGenError('Pick a video from the Studio gallery first.');
  const { ref, folderId } = await uploadGalleryVideo(setup.sourceVideo);
  const { tool, params } = openartVideoCall(setup, ref);
  if (tool === 'dub-video') return keepDubs({ ...setup, tool }, await runOpenArtAudioTool(tool, params), folderId, start);
  const full: SoundSetup = { ...setup, tool, variants: Number(params.variants) };
  const resources = await runOpenArtAudioTool(tool, params);
  const { videos, mixes, tracks, note } = pickVideoKeepers(resources);
  const label = soundLabel(full);
  const run: SoundSetup = { ...full, run: `run_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  const files: string[] = [];
  for (const res of videos) files.push(await saveSoundFile(res, 'video', run, label, { folderId }));
  for (const res of mixes) files.push(await saveSoundFile(res, 'audio', run, label, { folderId }));
  // Separate tracks stay out of the job's outputs; the take's drawer finds them by run.
  for (const t of tracks) await saveSoundFile(t.res, 'audio', run, `${label} · ${t.role}`, { folderId, track: t.role });
  if (!files.length) throw new ImageGenError('OpenArt finished but sent back no video or sound to keep.');
  return {
    filename: files[0],
    path: join(GALLERY_DIR, files[0]),
    backend: 'openart',
    model: tool,
    mediaType: videos.length ? 'video' : 'audio',
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(files.length > 1 ? { extraFiles: files.slice(1) } : {}),
    ...(note ? { notes: [note] } : {}),
  };
}

/** Which language one dubbed file is in: named in what OpenArt says about
 *  it, else by order when there is one file per language, else unknown. */
export function dubLanguageFor(res: OpenArtResource, languages: string[], index: number, count: number): string | undefined {
  if (languages.length === 1) return languages[0];
  const words = `${res.name ?? ''} ${res.label ?? ''} ${res.role ?? ''} ${res.kind ?? ''} ${res.url ? (() => { try { return new URL(res.url!).pathname; } catch { return ''; } })() : ''}`.toLowerCase();
  // Longest codes first, so pt_br is found before pt and es_419 before es.
  const byLength = [...languages].sort((a, b) => b.length - a.length);
  const named = byLength.find((code) => new RegExp(`(^|[^a-z])${code.replace('_', '[_-]')}([^a-z0-9]|$)`).test(words)
    || words.includes(dubLanguageName(code).toLowerCase()));
  if (named) return named;
  return count === languages.length ? languages[index] : undefined;
}

/** Dub: one finished video per language, in the original's folder, named
 *  with its language. Any sound OpenArt sends alongside goes in the drawer. */
async function keepDubs(setup: SoundSetup, resources: OpenArtResource[], folderId: string | undefined, start: number): Promise<GenerateResult> {
  const langs = setup.languages ?? [];
  const run: SoundSetup = { ...setup, run: `run_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  const videos = resources.filter((r) => resourceKind(r) === 'video');
  const audio = resources.filter((r) => resourceKind(r) !== 'video');
  const files: string[] = [];
  for (const [i, res] of videos.entries()) {
    const code = dubLanguageFor(res, langs, i, videos.length);
    const name = code ? dubLanguageName(code) : `Dub ${i + 1}`;
    files.push(await saveSoundFile(res, 'video', code ? { ...run, language: code } : run, `Dub · ${name}`, { folderId }));
  }
  for (const [i, res] of audio.entries()) {
    const code = dubLanguageFor(res, langs, i, audio.length);
    const name = code ? dubLanguageName(code) : `Sound ${i + 1}`;
    await saveSoundFile(res, 'audio', run, `Dub · ${name} · sound`, { folderId, track: name });
  }
  if (!files.length) throw new ImageGenError('OpenArt finished the dub but sent back no video to keep.');
  return {
    filename: files[0],
    path: join(GALLERY_DIR, files[0]),
    backend: 'openart',
    model: 'dub-video',
    mediaType: 'video',
    durationMs: Date.now() - start,
    costUsd: 0,
    ...(files.length > 1 ? { extraFiles: files.slice(1) } : {}),
  };
}

/** Price for a video room: needs the video on OpenArt first (uploading is free). */
export async function priceVideoSound(setup: SoundSetup): Promise<SoundPrice> {
  if (!setup.sourceVideo) throw new ImageGenError('Pick a video from the Studio gallery first.');
  const { ref } = await uploadGalleryVideo(setup.sourceVideo);
  const { tool, params } = openartVideoCall(setup, ref);
  return priceOpenArtSound(tool, params);
}

/** Put a Sound run in Studio's one queue. Returns the job id. */
export function startSoundJob(setup: SoundSetup): string {
  if (setup.engine === 'openart' && OPENART_TEXT_TOOLS[setup.room]) {
    const { tool } = openartTextCall(setup); // refuse a bad setup now, not in the queue
    return startStudioJob(
      { prompt: soundLabel(setup), backend: 'openart', openartModel: tool, sound: { ...setup, tool } },
      () => makeOpenArtTextSound(setup),
    );
  }
  if (setup.room === 'video') {
    if (!setup.sourceVideo) throw new ImageGenError('Pick a video from the Studio gallery first.');
    if (!setup.videoKind) throw new ImageGenError('Choose what to add to the video.');
    if (setup.videoKind === 'dub' && !setup.languages?.length) throw new ImageGenError('Pick at least one language to dub into.');
    const tool = OPENART_VIDEO_TOOLS[setup.videoKind];
    return startStudioJob(
      { prompt: soundLabel(setup), backend: 'openart', openartModel: tool, sound: { ...setup, tool } },
      () => makeVideoSound(setup),
    );
  }
  if (setup.room === 'dialogue') {
    checkDialogue(setup.lines);
    const full: SoundSetup = { ...setup, engine: 'elevenlabs' };
    return startStudioJob({ prompt: soundLabel(full), backend: 'elevenlabs', sound: full }, () => makeDialogue(full));
  }
  if (LAB_ROOMS.includes(setup.room)) {
    if (!setup.source && !setup.recording) throw new ImageGenError('Pick a sound from Library or upload one first.');
    if (setup.room === 'align' && !setup.lyrics) throw new ImageGenError('Paste the exact words first.');
    const full: SoundSetup = { ...setup, engine: 'elevenlabs' };
    return startStudioJob({ prompt: soundLabel(full), backend: 'elevenlabs', sound: full }, () => makeLab(full));
  }
  const eleven = setup.room === 'say' ? makeSay
    : setup.room === 'change' ? makeChange
    : setup.room === 'effects' && setup.engine === 'elevenlabs' ? makeElevenEffect
    : (setup.room === 'song' || setup.room === 'music') && setup.engine === 'elevenlabs' ? makeElevenMusic
    : null;
  if (eleven) {
    if ((setup.room === 'song' || setup.room === 'music') && !setup.prompt && !setup.plan) {
      throw new ImageGenError(`Describe the ${setup.room === 'song' ? 'song' : 'music'} first.`);
    }
    if ((setup.room === 'say' || setup.room === 'effects') && !setup.prompt) {
      throw new ImageGenError(setup.room === 'say' ? 'Type the line first.' : 'Say what the sound is first.');
    }
    if (setup.room === 'change' && !setup.recording) throw new ImageGenError('Upload a recording first.');
    if ((setup.room === 'say' || setup.room === 'change') && !setup.voice) throw new ImageGenError('Pick a voice first.');
    const full: SoundSetup = { ...setup, engine: 'elevenlabs' };
    return startStudioJob(
      { prompt: soundLabel(full), backend: 'elevenlabs', sound: full },
      () => eleven(full),
    );
  }
  throw new ImageGenError('That Sound room is not built yet.');
}
