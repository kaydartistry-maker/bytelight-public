// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Studio Sound, the ElevenLabs rooms: Say it (text to speech on Eleven v4),
 * Change it (the voice changer) and Effects when its switch is on ElevenLabs.
 *
 * Uses the ElevenLabs key the house already keeps (secret elevenlabs_api_key,
 * the one the chat voice uses), with no sign-in of its own. Leaves voice.ts and
 * the chat voices alone.
 *
 * Voices are the chat's own: the ID on each companion's card, or ELEVENLABS_VOICE_ID_<NAME>
 * (and any other ELEVENLABS_VOICE_ID_<NAME>), read here directly so there is never a quiet
 * fall back to the default voice. A voice with no ID says "Set up voice".
 *
 * The voice changer's model is read from ElevenLabs' own model list, not
 * typed here. ElevenLabs gives no price before a run, so the Studio shows an
 * estimate, labeled as one.
 */

import { companionVoiceId, voiceEnvName } from './companion-voice-id.js';
import { promises as fs } from 'fs';
import { basename, extname, join } from 'path';
import { getSecret } from './secrets.js';
import { GALLERY_DIR, ImageGenError, STUDIO_UPLOADS_DIR, type GenerateResult, type MusicPlan, type SoundSetup } from './image-gen.js';
import { soundStore } from './studio-sound.js';
import { listCompanions } from './db/rooms.js';

const API = 'https://api.elevenlabs.io/v1';

/** Text to speech model for Say it (her pick: Eleven v4). */
export const SAY_MODEL = 'eleven_v4';

/** Sound effects model (her pick: v3). Named outright because ElevenLabs'
 *  default, eleven_text_to_sound_v2, is removed on 1 Mar 2027, and effects
 *  models don't appear in its model list to be read from. */
export const EFFECTS_MODEL = 'eleven_text_to_sound_v3';

/** ElevenLabs Music model (her pick: v2.5). Named outright because the
 *  default, music_v1, is removed on 31 Jan 2027. */
export const MUSIC_MODEL = 'music_v2_5';

/** ElevenLabs Music lengths, in seconds. */
export const MUSIC_MIN_SECONDS = 3;
export const MUSIC_MAX_SECONDS = 600;
export const MUSIC_MAX_PROMPT = 4100;

/** ElevenLabs refuses more than this many characters in one request. */
export const MAX_SAY_CHARS = 5000;

// ─── Seams for tests ─────────────────────────────────────────────────

interface ElevenDeps {
  key: () => string | undefined;
  env: () => Record<string, string | undefined>;
  fetch: typeof fetch;
  readRecording: (name: string) => Promise<{ bytes: Buffer; filename: string }>;
  now: () => number;
  /** The house's companions, by id, in roster order. */
  companions: () => string[];
}

async function readStagedRecording(name: string): Promise<{ bytes: Buffer; filename: string }> {
  const clean = basename(name);
  if (clean !== name || !clean) throw new ImageGenError('Upload the recording again.');
  try {
    return { bytes: await fs.readFile(join(STUDIO_UPLOADS_DIR, clean)), filename: clean };
  } catch {
    throw new ImageGenError('That recording is gone. Upload it again.');
  }
}

const realDeps: ElevenDeps = {
  key: () => getSecret('elevenlabs_api_key'),
  env: () => process.env,
  fetch: (...args) => fetch(...args),
  readRecording: readStagedRecording,
  now: () => Date.now(),
  companions: () => {
    try { return listCompanions().map((c) => c.id.toLowerCase()); } catch { return []; }
  },
};
let deps: ElevenDeps = realDeps;

export function setElevenDeps(next: Partial<ElevenDeps> | null): void {
  deps = next ? { ...realDeps, ...next } : realDeps;
  voiceChangerModelCache = null;
}

/** For Audio Lab: one ElevenLabs request with the house key, through the
 *  same test seam as the rest of this file. */
export async function elevenRequest(path: string, init: RequestInit, what: string): Promise<Response> {
  const resp = await deps.fetch(`${API}${path}`, { ...init, headers: { 'xi-api-key': apiKey(), ...(init.headers ?? {}) } });
  if (!resp.ok) await refused(resp, what);
  return resp;
}

/** For Audio Lab: a staged upload's bytes (the same staging Change it uses). */
export function readStagedUpload(name: string): Promise<{ bytes: Buffer; filename: string }> {
  return deps.readRecording(name);
}

export function elevenNow(): number {
  return deps.now();
}

function apiKey(): string {
  const key = deps.key();
  if (!key) throw new ImageGenError('The ElevenLabs key is not set. Add it in Settings, under Voice.');
  return key;
}

async function refused(resp: Response, what: string): Promise<never> {
  const detail = await resp.text().catch(() => '');
  let words = detail;
  try {
    const parsed = JSON.parse(detail) as { detail?: { message?: string } | string };
    words = typeof parsed.detail === 'string' ? parsed.detail : parsed.detail?.message ?? detail;
  } catch { /* plain text */ }
  throw new ImageGenError(`ElevenLabs ${what} failed (${resp.status})${words ? `: ${words.slice(0, 200)}` : ''}`);
}

// ─── Voices ──────────────────────────────────────────────────────────

export interface StudioVoice {
  /** Lower-case name, as the chat uses it (a companion's id). */
  id: string;
  name: string;
  /** False when the chat has no voice ID for them: the chip says "Set up voice". */
  ready: boolean;
}

/** The chat's voices: the house's companions first, then anyone else with an ID. */
export function listStudioVoices(): StudioVoice[] {
  const env = deps.env();
  const named = new Map<string, string>();
  for (const [k, v] of Object.entries(env)) {
    const m = k.match(/^ELEVENLABS_VOICE_ID_(\w+)$/);
    if (m && v && v.trim()) named.set(m[1].toLowerCase(), v.trim());
  }
  const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
  const roster = [...new Set(deps.companions())].filter((id) => /^[\w-]+$/.test(id));
  const voices: StudioVoice[] = roster.map((id) => ({ id, name: title(id), ready: !!companionVoiceId(id, env) }));
  const taken = new Set(roster.map((id) => voiceEnvName(id).toLowerCase()));
  for (const id of [...named.keys()].sort()) {
    if (!taken.has(id)) voices.push({ id, name: title(id), ready: true });
  }
  return voices;
}

/** A Studio voice (one she designed or remixed) goes by studio:<its ElevenLabs id>. */
export const STUDIO_VOICE_PREFIX = 'studio:';

/** The ElevenLabs voice ID for a voice: a chat voice by name, or a Studio
 *  voice by its studio: id. Never the default voice. */
export function chatVoiceId(name: string | undefined): string {
  if (!name) throw new ImageGenError('Pick a voice first.');
  if (name.startsWith(STUDIO_VOICE_PREFIX)) {
    const id = name.slice(STUDIO_VOICE_PREFIX.length);
    if (!/^[A-Za-z0-9]{8,64}$/.test(id)) throw new ImageGenError('That Studio voice is not one the house knows. Pick it again.');
    return id;
  }
  const id = companionVoiceId(name, deps.env());
  if (!id) throw new ImageGenError(`${name.charAt(0).toUpperCase()}${name.slice(1)}'s voice is not set up yet.`);
  return id;
}

// ─── The voice changer's model, from ElevenLabs' list ────────────────

interface ElevenModel { model_id?: string; name?: string; can_do_voice_conversion?: boolean }

let voiceChangerModelCache: { id: string; at: number } | null = null;

/** Of ElevenLabs' models, the voice changer to use: one that can change a
 *  voice, preferring the one named as the voice changer, else the newest
 *  multilingual one, else the first that can. */
export function pickVoiceChangerModel(models: ElevenModel[]): string | null {
  const can = models.filter((m) => m.can_do_voice_conversion === true && typeof m.model_id === 'string');
  if (!can.length) return null;
  const changer = can.filter((m) => /voice_changer/.test(m.model_id!));
  const pool = changer.length ? changer : can.filter((m) => !/english/.test(m.model_id!));
  const list = pool.length ? pool : can;
  const version = (id: string) => Number(id.match(/_v(\d+)/)?.[1] ?? 0);
  return [...list].sort((a, b) => version(b.model_id!) - version(a.model_id!))[0].model_id!;
}

export async function voiceChangerModel(): Promise<string> {
  if (voiceChangerModelCache && deps.now() - voiceChangerModelCache.at < 3_600_000) return voiceChangerModelCache.id;
  const resp = await deps.fetch(`${API}/models`, { headers: { 'xi-api-key': apiKey() }, signal: AbortSignal.timeout(30_000) });
  if (!resp.ok) await refused(resp, 'model list');
  const models = await resp.json() as ElevenModel[];
  const id = pickVoiceChangerModel(Array.isArray(models) ? models : []);
  if (!id) throw new ImageGenError('ElevenLabs lists no model that can change a voice.');
  voiceChangerModelCache = { id, at: deps.now() };
  return id;
}

// ─── Estimates (ElevenLabs has no price before a run) ────────────────

/** Rough credit rates. These are estimates, shown as estimates; the first
 *  real runs show how close they are. One table so they are easy to correct. */
export const ESTIMATE_RATES = {
  /** Credits per character of text, Eleven v4. */
  sayPerChar: 1,
  /** Credits per minute of recording, voice changer. */
  changePerMinute: 1000,
  /** Credits per second of a sound effect with a set length. */
  effectsPerSecond: 40,
  /** Credits for a sound effect whose length ElevenLabs picks. */
  effectsAuto: 200,
  /** Credits per minute of music. A guess from ElevenLabs' $0.15 a minute
   *  against $0.08 per 1,000 speech characters; the real charge corrects it. */
  musicPerMinute: 1900,
  /** Credits per minute, Voice Isolator (ElevenLabs' own figure). */
  cleanPerMinute: 1000,
  /** Credits per minute, stem separation. ElevenLabs publishes no rate; a
   *  guess at the isolator's, until a real run says. */
  splitPerMinute: 1000,
  /** Credits per minute, Scribe. A guess from 30 hours on Starter's ~30,000
   *  credits; the real charge corrects it. */
  transcribePerMinute: 17,
  /** Credits per minute, forced alignment. No published rate; Scribe's guess. */
  alignPerMinute: 17,
};

const LAB_RATE: Partial<Record<SoundSetup['room'], { rate: number; what: string }>> = {
  clean: { rate: ESTIMATE_RATES.cleanPerMinute, what: 'to clean' },
  split: { rate: ESTIMATE_RATES.splitPerMinute, what: 'to split' },
  transcribe: { rate: ESTIMATE_RATES.transcribePerMinute, what: 'to write out' },
  align: { rate: ESTIMATE_RATES.alignPerMinute, what: 'to time' },
};

export interface ElevenEstimate {
  engine: 'elevenlabs';
  estimate: true;
  credits: number;
  /** What the estimate is worked out from, in plain words. */
  basis: string;
}

export function estimateEleven(setup: SoundSetup, recordingSeconds?: number): ElevenEstimate {
  if (setup.room === 'dialogue') {
    const chars = (setup.lines ?? []).reduce((t, l) => t + l.text.length, 0);
    return { engine: 'elevenlabs', estimate: true, credits: Math.ceil(chars * ESTIMATE_RATES.sayPerChar), basis: `${chars} character${chars === 1 ? '' : 's'} of dialogue` };
  }
  if (setup.room === 'say') {
    const chars = (setup.prompt ?? '').length;
    return { engine: 'elevenlabs', estimate: true, credits: Math.ceil(chars * ESTIMATE_RATES.sayPerChar), basis: `${chars} character${chars === 1 ? '' : 's'}` };
  }
  if (setup.room === 'change') {
    const secs = Math.max(0, Number(recordingSeconds) || 0);
    return { engine: 'elevenlabs', estimate: true, credits: Math.ceil((secs / 60) * ESTIMATE_RATES.changePerMinute), basis: `${Math.round(secs)} second recording` };
  }
  if (setup.room === 'effects') {
    if (setup.duration) {
      const seconds = Math.min(30, Math.max(0.5, setup.duration));
      return { engine: 'elevenlabs', estimate: true, credits: Math.ceil(seconds * ESTIMATE_RATES.effectsPerSecond), basis: `${seconds} second effect` };
    }
    return { engine: 'elevenlabs', estimate: true, credits: ESTIMATE_RATES.effectsAuto, basis: 'length picked by ElevenLabs' };
  }
  if (setup.room === 'song' || setup.room === 'music') {
    const secs = musicSeconds(setup);
    return { engine: 'elevenlabs', estimate: true, credits: Math.ceil((secs / 60) * ESTIMATE_RATES.musicPerMinute), basis: `${formatSecs(secs)} of music` };
  }
  const lab = LAB_RATE[setup.room];
  if (lab) {
    const secs = Math.max(0, Number(recordingSeconds) || 0);
    return { engine: 'elevenlabs', estimate: true, credits: Math.ceil((secs / 60) * lab.rate), basis: secs ? `${formatSecs(Math.round(secs))} ${lab.what}` : `length unknown yet` };
  }
  throw new ImageGenError('That room does not run on ElevenLabs.');
}

function formatSecs(secs: number): string {
  const m = Math.floor(secs / 60);
  const r = Math.round(secs % 60);
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r} seconds`;
}

/** How long a music run will be: the plan's sections added up, else the length she set, else 60 seconds. */
export function musicSeconds(setup: Pick<SoundSetup, 'plan' | 'duration'>): number {
  if (setup.plan?.sections.length) return setup.plan.sections.reduce((t, sec) => t + sec.duration_ms, 0) / 1000;
  return Math.min(MUSIC_MAX_SECONDS, Math.max(MUSIC_MIN_SECONDS, setup.duration ?? 60));
}

// ─── Music ───────────────────────────────────────────────────────────

function strings(raw: unknown, maxItems: number, maxLen: number): string[] {
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : [];
}

/** ElevenLabs Music v2.5 speaks in chunks: each one a block of text whose
 *  first line may name the part ("[Verse 1]"), with its own styles and no
 *  song-wide styles. The phone edits sections, so chunks are read into
 *  sections here: styles every chunk shares become the song's styles, the
 *  rest stay with their part. */
function sectionsFromChunks(chunks: unknown[]): Record<string, unknown> {
  const parts = chunks.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  const pos = parts.map((c) => strings(c.positive_styles, 40, 200));
  const neg = parts.map((c) => strings(c.negative_styles, 40, 200));
  const shared = (lists: string[][]) => (lists.length ? lists[0].filter((st) => lists.every((l) => l.includes(st))) : []);
  const gPos = shared(pos);
  const gNeg = shared(neg);
  return {
    positive_global_styles: gPos,
    negative_global_styles: gNeg,
    sections: parts.map((c, i) => {
      const rows = (typeof c.text === 'string' ? c.text : '').split('\n').map((l) => l.trim()).filter(Boolean);
      const head = rows[0]?.match(/^\[(.+)\]$/);
      return {
        section_name: head ? head[1] : '',
        positive_local_styles: pos[i].filter((st) => !gPos.includes(st)),
        negative_local_styles: neg[i].filter((st) => !gNeg.includes(st)),
        duration_ms: c.duration_ms,
        lines: head ? rows.slice(1) : rows,
      };
    }),
  };
}

/** What ElevenLabs Music v2.5 takes as a composition plan: our sections
 *  written back out as chunks, the song's styles carried on every chunk. */
export function chunkPlan(plan: MusicPlan): { chunks: Array<Record<string, unknown>> } {
  return {
    chunks: plan.sections.map((sec) => ({
      text: [...(sec.section_name.trim() ? [`[${sec.section_name.trim()}]`] : []), ...sec.lines].join('\n'),
      duration_ms: sec.duration_ms,
      positive_styles: [...plan.positive_global_styles, ...sec.positive_local_styles],
      negative_styles: [...plan.negative_global_styles, ...sec.negative_local_styles],
      context_adherence: 'high',
      conditioning_ref: null,
      condition_strength: null,
    })),
  };
}

/** A music plan from ElevenLabs or from the phone, checked and bounded.
 *  Takes the sections shape or v2.5's chunks. Null when it has no usable
 *  sections. */
export function cleanMusicPlan(input: unknown): MusicPlan | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const r = !Array.isArray(raw.sections) && Array.isArray(raw.chunks) ? sectionsFromChunks(raw.chunks) : raw;
  const sections = (Array.isArray(r.sections) ? r.sections : []).slice(0, 30).flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const sec = x as Record<string, unknown>;
    const ms = Number(sec.duration_ms);
    if (!Number.isFinite(ms) || ms <= 0) return [];
    return [{
      section_name: (typeof sec.section_name === 'string' && sec.section_name.trim() ? sec.section_name.trim() : 'Section').slice(0, 60),
      positive_local_styles: strings(sec.positive_local_styles, 20, 200),
      negative_local_styles: strings(sec.negative_local_styles, 20, 200),
      duration_ms: Math.round(Math.min(120_000, Math.max(3_000, ms))),
      lines: strings(sec.lines, 50, 200),
    }];
  });
  if (!sections.length) return null;
  const total = sections.reduce((t, sec) => t + sec.duration_ms, 0);
  if (total > MUSIC_MAX_SECONDS * 1000) return null;
  return {
    positive_global_styles: strings(r.positive_global_styles, 20, 200),
    negative_global_styles: strings(r.negative_global_styles, 20, 200),
    sections,
  };
}

/** The free section preview: ElevenLabs plans the song without making it. */
export async function planElevenMusic(setup: Pick<SoundSetup, 'room' | 'prompt' | 'duration'>): Promise<MusicPlan> {
  const words = (setup.prompt ?? '').trim();
  if (!words) throw new ImageGenError(`Describe the ${setup.room === 'song' ? 'song' : 'music'} first.`);
  const instrumental = setup.room === 'music';
  const resp = await deps.fetch(`${API}/music/plan`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: (instrumental ? `${words}. Instrumental, no vocals.` : words).slice(0, MUSIC_MAX_PROMPT),
      music_length_ms: Math.round(musicSeconds({ duration: setup.duration }) * 1000),
      model_id: MUSIC_MODEL,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!resp.ok) await refused(resp, 'music plan');
  const plan = cleanMusicPlan(await resp.json());
  if (!plan) throw new ImageGenError('ElevenLabs sent back a plan with no sections. Try other words.');
  return instrumental ? { ...plan, sections: plan.sections.map((sec) => ({ ...sec, lines: [] })) } : plan;
}

/** Song or Instrumental with the switch on ElevenLabs: from her plan when
 *  she previewed one, else from her words. */
export async function makeElevenMusic(setup: SoundSetup): Promise<GenerateResult> {
  const start = deps.now();
  const words = (setup.prompt ?? '').trim();
  const instrumental = setup.room === 'music';
  const plan = setup.plan ? cleanMusicPlan(setup.plan) : null;
  if (!plan && !words) throw new ImageGenError(`Describe the ${instrumental ? 'music' : 'song'} first.`);
  const body: Record<string, unknown> = plan
    ? { composition_plan: chunkPlan(instrumental ? { ...plan, sections: plan.sections.map((sec) => ({ ...sec, lines: [] })) } : plan), model_id: MUSIC_MODEL }
    : {
        prompt: words.slice(0, MUSIC_MAX_PROMPT),
        music_length_ms: Math.round(musicSeconds(setup) * 1000),
        model_id: MUSIC_MODEL,
        ...(instrumental ? { force_instrumental: true } : {}),
      };
  const resp = await deps.fetch(`${API}/music`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(600_000),
  });
  if (!resp.ok) await refused(resp, 'music');
  const label = words || plan?.sections.map((sec) => sec.section_name).join(' · ') || (instrumental ? 'Music' : 'Song');
  return fileSound(resp, { ...setup, engine: 'elevenlabs', tool: MUSIC_MODEL, ...(plan ? { plan } : {}) }, label, MUSIC_MODEL, start);
}

// ─── Runs ────────────────────────────────────────────────────────────

/** What ElevenLabs says a run really cost: its character-cost header, in
 *  credits. Undefined when the header is missing or not a number. */
export function chargedCredits(resp: Pick<Response, 'headers'>): number | undefined {
  const raw = resp.headers.get('character-cost');
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function fileSound(resp: Response, setup: SoundSetup, label: string, model: string, start: number): Promise<GenerateResult> {
  const bytes = Buffer.from(await resp.arrayBuffer());
  const charged = chargedCredits(resp);
  const filename = await soundStore()('.mp3', 'snd', bytes, {
    createdAt: new Date().toISOString(),
    prompt: label,
    model,
    backend: 'elevenlabs',
    sound: { ...setup, part: 'audio', ...(charged === undefined ? {} : { charged }) },
  });
  return {
    filename,
    path: join(GALLERY_DIR, filename),
    backend: 'elevenlabs',
    model,
    mediaType: 'audio',
    durationMs: deps.now() - start,
    costUsd: 0,
  };
}

/** Say it: one line in the chat's voice, on Eleven v4. */
export async function makeSay(setup: SoundSetup): Promise<GenerateResult> {
  const start = deps.now();
  const line = setup.prompt ?? '';
  if (!line.trim()) throw new ImageGenError('Type the line first.');
  if (line.length > MAX_SAY_CHARS) throw new ImageGenError(`That is ${line.length} characters; ElevenLabs takes up to ${MAX_SAY_CHARS} at once.`);
  const voiceId = chatVoiceId(setup.voice);
  const resp = await deps.fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: line, model_id: SAY_MODEL }),
    signal: AbortSignal.timeout(300_000),
  });
  if (!resp.ok) await refused(resp, 'speech');
  return fileSound(resp, { ...setup, tool: SAY_MODEL }, line, SAY_MODEL, start);
}

const RECORDING_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.mp4': 'audio/mp4',
};

/** Change it: her recording, in the chat's voice. */
export async function makeChange(setup: SoundSetup): Promise<GenerateResult> {
  const start = deps.now();
  if (!setup.recording) throw new ImageGenError('Upload a recording first.');
  const voiceId = chatVoiceId(setup.voice);
  const model = await voiceChangerModel();
  const rec = await deps.readRecording(setup.recording);
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(rec.bytes)], { type: RECORDING_TYPES[extname(rec.filename).toLowerCase()] ?? 'application/octet-stream' }), rec.filename);
  form.append('model_id', model);
  // Voice Changer v2's own settings, sent only when she changed them.
  if (setup.changeMode === 'singing') form.append('voice_changer_mode', 'singing');
  if (setup.pitch) form.append('pitch_shift_semitones', String(setup.pitch));
  if (setup.denoise) form.append('remove_background_noise', 'true');
  const resp = await deps.fetch(`${API}/speech-to-speech/${encodeURIComponent(voiceId)}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), Accept: 'audio/mpeg' },
    body: form,
    signal: AbortSignal.timeout(300_000),
  });
  if (!resp.ok) await refused(resp, 'voice changer');
  const label = `${setup.voice ? setup.voice.charAt(0).toUpperCase() + setup.voice.slice(1) : 'Changed'} voice`;
  return fileSound(resp, { ...setup, tool: model }, label, model, start);
}

/** Effects with the switch on ElevenLabs. */
export async function makeElevenEffect(setup: SoundSetup): Promise<GenerateResult> {
  const start = deps.now();
  const words = setup.prompt ?? '';
  if (!words.trim()) throw new ImageGenError('Say what the sound is first.');
  const body: Record<string, unknown> = { text: words, model_id: EFFECTS_MODEL };
  // ElevenLabs takes 0.5 to 30 seconds; the phone caps it, the house holds it too.
  if (setup.duration) body.duration_seconds = Math.min(30, Math.max(0.5, setup.duration));
  if (setup.loop) body.loop = true;
  if (typeof setup.influence === 'number') body.prompt_influence = setup.influence;
  const resp = await deps.fetch(`${API}/sound-generation`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  if (!resp.ok) await refused(resp, 'sound effect');
  return fileSound(resp, { ...setup, tool: EFFECTS_MODEL }, words, EFFECTS_MODEL, start);
}
