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

import { promises as fs } from 'fs';
import { extname, join } from 'path';
import {
  GALLERY_DIR,
  ImageGenError,
  newGalleryName,
  openartCall,
  parseFirstJson,
  recordGalleryMeta,
  startStudioJob,
  type GalleryMeta,
  type GenerateResult,
  type SoundRoom,
  type SoundSetup,
} from './image-gen.js';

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
};
let deps: SoundDeps = realDeps;

/** Tests hand in fake OpenArt and fake downloads. Null restores the house's own. */
export function setSoundDeps(next: Partial<SoundDeps> | null): void {
  deps = next ? { ...realDeps, ...next } : realDeps;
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
  if (!['song', 'music', 'effects', 'video', 'say', 'change'].includes(room)) return { error: 'That Sound room does not exist.' };
  const engine = r.engine === 'elevenlabs' ? 'elevenlabs' : 'openart';
  const setup: SoundSetup = { room, engine };
  const prompt = text(r.prompt);
  if (prompt) setup.prompt = prompt.slice(0, MAX_PROMPT);
  if (room === 'song') {
    const lyrics = text(r.lyrics);
    if (lyrics) setup.lyrics = lyrics.slice(0, MAX_PROMPT);
  }
  if (Number.isFinite(Number(r.duration)) && r.duration !== null && r.duration !== '') setup.duration = Number(r.duration);
  if (Number.isFinite(Number(r.variants)) && r.variants !== null && r.variants !== '') setup.variants = clamp(Math.round(Number(r.variants)), 1, 3);
  if (room === 'video') {
    if (r.videoKind === 'sound' || r.videoKind === 'music' || r.videoKind === 'sfx') setup.videoKind = r.videoKind;
    const src = text(r.sourceVideo);
    if (src) setup.sourceVideo = src;
  }
  const voice = text(r.voice);
  if (voice && (room === 'say' || room === 'change')) setup.voice = voice.toLowerCase();
  const recording = text(r.recording);
  if (recording && room === 'change') setup.recording = recording;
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
  const runText = await deps.call('openart_run_audio_tool', { tool, params });
  const run = parseFirstJson(runText) as { historyId?: string; status?: string; error?: string } | null;
  if (!run?.historyId || run.status === 'FAILED') {
    throw new ImageGenError(`OpenArt did not start the ${tool} run: ${run?.error || runText.slice(0, 300)}`);
  }
  let blanks = 0;
  while (Date.now() - start < timeoutMs) {
    const w = parseFirstJson(await deps.call('openart_creation_wait', {
      historyId: run.historyId, timeoutSeconds: 90,
    })) as WaitStatus | null;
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
  throw new ImageGenError(`OpenArt ${tool} timed out (${Math.round(timeoutMs / 60000)} min).`);
}

/** Download one OpenArt file into the gallery and file its card. */
export async function saveSoundFile(
  res: OpenArtResource,
  kind: 'audio' | 'video',
  setup: SoundSetup,
  label: string,
  extra: { folderId?: string } = {},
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
    sound: { ...setup, part: kind },
  });
}

/** The words a sound job shows in the queue and the gallery. */
export function soundLabel(setup: SoundSetup): string {
  const named: Record<SoundRoom, string> = {
    song: 'Song', music: 'Music', effects: 'Sound effect', video: 'Sound for a video', say: 'Voice line', change: 'Changed voice',
  };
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

/** Put a Sound run in Studio's one queue. Returns the job id. */
export function startSoundJob(setup: SoundSetup): string {
  if (setup.engine === 'openart' && OPENART_TEXT_TOOLS[setup.room]) {
    const { tool } = openartTextCall(setup); // refuse a bad setup now, not in the queue
    return startStudioJob(
      { prompt: soundLabel(setup), backend: 'openart', openartModel: tool, sound: { ...setup, tool } },
      () => makeOpenArtTextSound(setup),
    );
  }
  throw new ImageGenError('That Sound room is not built yet.');
}
