// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Studio Sound, Audio Lab: four ElevenLabs tools that work on a sound she
 * already has, from Library or a fresh upload.
 *
 *  - Clean a voice: Voice Isolator. A new take, the voice without the room.
 *  - Split a song: stem separation, 2 or 6 parts. The parts share one run,
 *    so the take's Tracks drawer lists them all.
 *  - Speech to text: Scribe, speakers labelled. The words are kept on the
 *    file they came from.
 *  - Time lyrics: forced alignment of the exact words she gives. Kept on the
 *    file too; the phone turns them into captions.
 *
 * Same house key and same queue as the other ElevenLabs rooms. The chat's
 * own transcription and voice.ts are not touched.
 */

import { promises as fs, existsSync } from 'fs';
import { basename, extname, join } from 'path';
import { unzipSync } from 'fflate';
import {
  GALLERY_DIR,
  ImageGenError,
  addGalleryWords,
  galleryMediaType,
  getGalleryMeta,
  type GenerateResult,
  type SoundRoom,
  type SoundSetup,
  type SoundWord,
  type SoundWords,
  type SoundWordsSet,
} from './image-gen.js';
import { chargedCredits, elevenNow, elevenRequest, readStagedUpload } from './studio-sound-elevenlabs.js';
import { soundStore } from './studio-sound.js';

export const LAB_ROOMS: SoundRoom[] = ['clean', 'split', 'transcribe', 'align'];

/** Speech to text model (her pick: the newest Scribe). */
export const TRANSCRIBE_MODEL = 'scribe_v3';

/** What forced alignment is filed under; it takes no model of its own. */
export const ALIGN_MODEL = 'forced-alignment';
export const ISOLATE_MODEL = 'voice-isolator';

export const STEM_VARIANTS: Record<2 | 6, string> = { 2: 'two_stems_v1', 6: 'six_stems_v1' };

/** The words she can paste for Time lyrics. */
export const MAX_LYRICS = 10_000;

/** Kept words per file, so a long recording can't swell the gallery index. */
const MAX_WORDS = 20_000;

const AUDIO_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg', '.flac': 'audio/flac', '.webm': 'audio/webm',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};

// ─── Seams for tests ─────────────────────────────────────────────────

export interface LabInput {
  bytes: Buffer;
  filename: string;
  /** Set when it came from Library. */
  galleryName?: string;
  folderId?: string;
  /** The words its card goes by, for the new take's label. */
  label: string;
  video: boolean;
}

interface LabDeps {
  readGallery: (name: string) => Promise<LabInput>;
  addWords: (filename: string, kind: keyof SoundWordsSet, words: SoundWords) => Promise<void>;
}

async function readGalleryFile(name: string): Promise<LabInput> {
  const clean = basename(name);
  const kind = galleryMediaType(clean);
  const path = join(GALLERY_DIR, clean);
  if (clean !== name || (kind !== 'audio' && kind !== 'video') || !existsSync(path)) {
    throw new ImageGenError('Pick a sound or video from Library first.');
  }
  const [bytes, meta] = await Promise.all([fs.readFile(path), getGalleryMeta(clean)]);
  return { bytes, filename: clean, galleryName: clean, folderId: meta?.folderId, label: meta?.prompt || clean, video: kind === 'video' };
}

const realDeps: LabDeps = { readGallery: readGalleryFile, addWords: addGalleryWords };
let deps: LabDeps = realDeps;

export function setLabDeps(next: Partial<LabDeps> | null): void {
  deps = next ? { ...realDeps, ...next } : realDeps;
}

// ─── The input ───────────────────────────────────────────────────────

/** The file a Lab tool works on: from Library, or her upload. Split a song
 *  and Time lyrics take sounds only (ElevenLabs reads audio for those). */
export async function labInput(setup: SoundSetup): Promise<LabInput> {
  let input: LabInput;
  if (setup.source) {
    input = await deps.readGallery(setup.source);
  } else if (setup.recording) {
    const up = await readStagedUpload(setup.recording);
    const kind = galleryMediaType(up.filename);
    // Words are kept on the file, so the file has to be one Library can show.
    if (!kind && (setup.room === 'transcribe' || setup.room === 'align')) {
      throw new ImageGenError('Upload an MP3, WAV, M4A or MP4 so its words can be kept with it.');
    }
    input = { bytes: up.bytes, filename: up.filename, label: uploadName(up.filename), video: kind === 'video' };
  } else {
    throw new ImageGenError('Pick a sound from Library or upload one first.');
  }
  if (input.video && (setup.room === 'split' || setup.room === 'align')) {
    throw new ImageGenError(`${setup.room === 'split' ? 'Split a song' : 'Time lyrics'} needs a sound, not a video.`);
  }
  return input;
}

/** An upload's own name, without the staging prefix. */
function uploadName(staged: string): string {
  return staged.replace(/^\d+-[0-9a-f]{6}-/i, '') || staged;
}

function fileBlob(input: LabInput): Blob {
  return new Blob([new Uint8Array(input.bytes)], { type: AUDIO_TYPES[extname(input.filename).toLowerCase()] ?? 'application/octet-stream' });
}

// ─── Words ───────────────────────────────────────────────────────────

/** Scribe's words, kept as words (spacing dropped), speakers named Speaker 1, 2... */
export function wordsFromScribe(raw: unknown): { text: string; words: SoundWord[] } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { text?: unknown; words?: unknown };
  const speakers = new Map<string, string>();
  const words: SoundWord[] = [];
  for (const w of Array.isArray(r.words) ? r.words : []) {
    if (!w || typeof w !== 'object') continue;
    const x = w as { text?: unknown; start?: unknown; end?: unknown; type?: unknown; speaker_id?: unknown };
    if (x.type === 'spacing' || typeof x.text !== 'string' || !x.text.trim()) continue;
    const start = Number(x.start);
    const end = Number(x.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const word: SoundWord = { text: x.text.trim(), start, end };
    if (typeof x.speaker_id === 'string' && x.speaker_id) {
      if (!speakers.has(x.speaker_id)) speakers.set(x.speaker_id, `Speaker ${speakers.size + 1}`);
      word.speaker = speakers.get(x.speaker_id);
    }
    words.push(word);
    if (words.length >= MAX_WORDS) break;
  }
  return { text: typeof r.text === 'string' ? r.text.trim() : words.map((w) => w.text).join(' '), words };
}

/** Forced alignment's words, with their times. */
export function wordsFromAlignment(raw: unknown): SoundWord[] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { words?: unknown };
  const out: SoundWord[] = [];
  for (const w of Array.isArray(r.words) ? r.words : []) {
    if (!w || typeof w !== 'object') continue;
    const x = w as { text?: unknown; start?: unknown; end?: unknown };
    const start = Number(x.start);
    const end = Number(x.end);
    if (typeof x.text !== 'string' || !x.text.trim() || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    out.push({ text: x.text.trim(), start, end });
    if (out.length >= MAX_WORDS) break;
  }
  return out;
}

// ─── Split a song ────────────────────────────────────────────────────

const STEM_ORDER = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other', 'instrumental', 'accompaniment'];

/** A stem's name for the drawer, from its file name in ElevenLabs' zip. */
export function stemName(file: string): string {
  const stem = basename(file, extname(file)).replace(/[_-]+/g, ' ').trim().toLowerCase();
  if (/\b(no|without)\s+vocals?\b|instrumental|accompaniment|backing/.test(stem)) return 'Backing';
  const known = STEM_ORDER.find((k) => new RegExp(`\\b${k}`).test(stem));
  const word = known ?? stem.split(' ').pop() ?? 'Part';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** The sound files in the zip, vocals first, as named parts. */
export function stemsFromZip(zip: Uint8Array): Array<{ name: string; ending: string; bytes: Buffer }> {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(zip); } catch { throw new ImageGenError('ElevenLabs sent the parts in a file the house could not open.'); }
  const parts = Object.entries(files)
    .filter(([path, bytes]) => !path.endsWith('/') && !path.includes('__MACOSX') && bytes.length > 0 && galleryMediaType(path) === 'audio')
    .map(([path, bytes]) => ({ name: stemName(path), ending: extname(path).toLowerCase(), bytes: Buffer.from(bytes) }));
  const rank = (n: string) => { const i = ['Vocals', 'Backing', 'Drums', 'Bass', 'Guitar', 'Piano', 'Other'].indexOf(n); return i < 0 ? 99 : i; };
  return parts.sort((a, b) => rank(a.name) - rank(b.name));
}

// ─── Runs ────────────────────────────────────────────────────────────

function result(filename: string, model: string, mediaType: 'audio' | 'video', start: number, extra: Partial<GenerateResult> = {}): GenerateResult {
  return { filename, path: join(GALLERY_DIR, filename), backend: 'elevenlabs', model, mediaType, durationMs: elevenNow() - start, costUsd: 0, ...extra };
}

/** An upload that words are kept on needs a home: it goes into Library first. */
async function homeFor(input: LabInput, setup: SoundSetup): Promise<{ filename: string; video: boolean }> {
  if (input.galleryName) return { filename: input.galleryName, video: input.video };
  const ending = extname(input.filename).toLowerCase() || '.mp3';
  const filename = await soundStore()(ending, 'snd', input.bytes, {
    createdAt: new Date().toISOString(),
    prompt: `Your upload · ${input.label}`,
    model: 'upload',
    backend: 'upload',
    sound: { room: setup.room, engine: 'elevenlabs', part: input.video ? 'video' : 'audio' },
  });
  return { filename, video: input.video };
}

export async function makeLab(setup: SoundSetup): Promise<GenerateResult> {
  const start = elevenNow();
  const input = await labInput(setup);
  const lab: SoundSetup = { ...setup, engine: 'elevenlabs' };

  if (setup.room === 'clean') {
    const form = new FormData();
    form.append('audio', fileBlob(input), input.filename);
    const resp = await elevenRequest('/audio-isolation', { method: 'POST', headers: { Accept: 'audio/mpeg' }, body: form, signal: AbortSignal.timeout(900_000) }, 'voice isolator');
    const bytes = Buffer.from(await resp.arrayBuffer());
    const charged = chargedCredits(resp);
    const filename = await soundStore()('.mp3', 'snd', bytes, {
      createdAt: new Date().toISOString(),
      prompt: `Clean voice · ${input.label}`,
      model: ISOLATE_MODEL,
      backend: 'elevenlabs',
      ...(input.folderId ? { folderId: input.folderId } : {}),
      sound: { ...lab, tool: ISOLATE_MODEL, part: 'audio', ...(charged === undefined ? {} : { charged }) },
    });
    return result(filename, ISOLATE_MODEL, 'audio', start);
  }

  if (setup.room === 'split') {
    const stems = setup.stems === 6 ? 6 : 2;
    const form = new FormData();
    form.append('file', fileBlob(input), input.filename);
    form.append('stem_variation_id', STEM_VARIANTS[stems]);
    const resp = await elevenRequest('/music/stem-separation', { method: 'POST', body: form, signal: AbortSignal.timeout(1_800_000) }, 'stem separation');
    const parts = stemsFromZip(new Uint8Array(await resp.arrayBuffer()));
    if (!parts.length) throw new ImageGenError('ElevenLabs finished but sent back no parts.');
    const charged = chargedCredits(resp);
    const run = `run_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const tool = STEM_VARIANTS[stems];
    const files: string[] = [];
    for (const [i, part] of parts.entries()) {
      files.push(await soundStore()(part.ending, 'snd', part.bytes, {
        createdAt: new Date().toISOString(),
        prompt: `${part.name} · ${input.label}`,
        model: tool,
        backend: 'elevenlabs',
        ...(input.folderId ? { folderId: input.folderId } : {}),
        // The first part is the take; every part, it included, is in its Tracks drawer.
        sound: { ...lab, stems, tool, run, track: part.name, part: i === 0 ? 'audio' : 'track', ...(i === 0 && charged !== undefined ? { charged } : {}) },
      }));
    }
    return result(files[0], tool, 'audio', start);
  }

  if (setup.room === 'transcribe') {
    const form = new FormData();
    form.append('file', fileBlob(input), input.filename);
    form.append('model_id', TRANSCRIBE_MODEL);
    form.append('diarize', 'true');
    form.append('timestamps_granularity', 'word');
    form.append('tag_audio_events', 'true');
    const resp = await elevenRequest('/speech-to-text', { method: 'POST', body: form, signal: AbortSignal.timeout(1_800_000) }, 'speech to text');
    const { text, words } = wordsFromScribe(await resp.json().catch(() => ({})));
    if (!text && !words.length) throw new ImageGenError('ElevenLabs heard no words in that file.');
    const home = await homeFor(input, setup);
    const charged = chargedCredits(resp);
    await deps.addWords(home.filename, 'speech', { text, words, model: TRANSCRIBE_MODEL, at: new Date().toISOString(), ...(charged === undefined ? {} : { charged }) });
    return result(home.filename, TRANSCRIBE_MODEL, home.video ? 'video' : 'audio', start);
  }

  if (setup.room === 'align') {
    const lyrics = setup.lyrics?.trim();
    if (!lyrics) throw new ImageGenError('Paste the exact words first.');
    const form = new FormData();
    form.append('file', fileBlob(input), input.filename);
    form.append('text', lyrics);
    const resp = await elevenRequest('/forced-alignment', { method: 'POST', body: form, signal: AbortSignal.timeout(1_800_000) }, 'lyric timing');
    const words = wordsFromAlignment(await resp.json().catch(() => ({})));
    if (!words.length) throw new ImageGenError('ElevenLabs could not line those words up with the song.');
    const home = await homeFor(input, setup);
    const charged = chargedCredits(resp);
    await deps.addWords(home.filename, 'lyrics', { text: lyrics, words, model: ALIGN_MODEL, at: new Date().toISOString(), ...(charged === undefined ? {} : { charged }) });
    return result(home.filename, ALIGN_MODEL, 'audio', start);
  }

  throw new ImageGenError('That Audio Lab tool does not exist.');
}
