// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Studio Sound, Voices beyond Say it and Change it:
 *
 *  - Design: describe a voice, hear three previews, save the one she likes.
 *  - Remix: start from any voice (Saint and Tyson too) and describe a change;
 *    saving always makes a new voice, the one it started from never changes.
 *  - Dialogue: several voices, one line each, in one take.
 *
 * Voices she saves here are Studio voices: marked with a label in her own
 * ElevenLabs account, so the house finds them there and keeps no list of
 * its own. Hide only takes one off Studio's list (kept in house config);
 * nothing in this file, or anywhere in the house, deletes an ElevenLabs
 * voice. The chat voices and voice.ts are not touched.
 */

import { ImageGenError, type GenerateResult, type SoundSetup } from './image-gen.js';
import { chargedCredits, chatVoiceId, elevenNow, elevenRequest, fileSound, listStudioVoices, STUDIO_VOICE_PREFIX } from './studio-sound-elevenlabs.js';

/** Voice design model (her pick: the newest). */
export const DESIGN_MODEL = 'eleven_ttv_v4';
/** Dialogue model (her pick: the one Say it uses, so a voice sounds the same). */
export const DIALOGUE_MODEL = 'eleven_v4';

/** The label that marks a voice in her account as one Studio made. */
export const STUDIO_LABEL = 'bytelight_studio';

export const MAX_DIALOGUE_LINES = 60;
/** ElevenLabs asks for about 2,000 characters a dialogue take. */
export const MAX_DIALOGUE_CHARS = 2000;
export const MAX_DIALOGUE_VOICES = 10;

// ─── Studio voices ───────────────────────────────────────────────────

export interface DesignedVoice {
  /** studio:<ElevenLabs voice id>, the way Say it, Change it and Dialogue name it. */
  id: string;
  name: string;
  description: string;
}

/** The voices in her account that Studio saved, by their label. */
export function pickStudioVoices(raw: unknown): DesignedVoice[] {
  const list = (raw && typeof raw === 'object' ? (raw as { voices?: unknown }).voices : null);
  if (!Array.isArray(list)) return [];
  return list
    .filter((v): v is { voice_id: string; name?: string; description?: string; labels?: Record<string, string> } =>
      !!v && typeof v === 'object' && typeof (v as { voice_id?: unknown }).voice_id === 'string')
    .filter((v) => v.labels?.[STUDIO_LABEL] === 'yes')
    .map((v) => ({ id: `${STUDIO_VOICE_PREFIX}${v.voice_id}`, name: v.name?.trim() || 'Studio voice', description: v.description?.trim() ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listDesignedVoices(): Promise<DesignedVoice[]> {
  return (await readAccountVoices()).studio;
}

/** ElevenLabs' own free preview of each voice in her account, by voice id.
 *  Only https addresses; a voice without one has none. */
export function pickVoicePreviews(raw: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const list = (raw && typeof raw === 'object' ? (raw as { voices?: unknown }).voices : null);
  if (!Array.isArray(list)) return out;
  for (const v of list) {
    const x = (v ?? {}) as { voice_id?: unknown; preview_url?: unknown };
    if (typeof x.voice_id === 'string' && typeof x.preview_url === 'string' && /^https:\/\//.test(x.preview_url)) out.set(x.voice_id, x.preview_url);
  }
  return out;
}

/** One read of her ElevenLabs voices: the Studio ones, and every free preview. */
export async function readAccountVoices(): Promise<{ studio: DesignedVoice[]; previews: Map<string, string> }> {
  const resp = await elevenRequest('/voices', { method: 'GET', signal: AbortSignal.timeout(30_000) }, 'voice list');
  const raw = await resp.json().catch(() => ({}));
  return { studio: pickStudioVoices(raw), previews: pickVoicePreviews(raw) };
}

/** A voice's free preview, from its studio: id or a chat voice's name. */
export function previewFor(voice: string, previews: Map<string, string>): string | null {
  try { return previews.get(chatVoiceId(voice)) ?? null; } catch { return null; }
}

/** Hidden Studio voices, by their studio: id, as kept in house config. */
export function cleanHiddenVoices(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && /^studio:[A-Za-z0-9]{8,64}$/.test(x)))].slice(0, 500);
}

// ─── Design and remix: previews ──────────────────────────────────────

export interface VoicePreview {
  /** ElevenLabs' generated_voice_id: what Save keeps. */
  id: string;
  /** The preview to play, as a data address. */
  audio: string;
  seconds: number | null;
}

export interface VoicePreviews {
  previews: VoicePreview[];
  /** The words the previews say. */
  text: string;
  charged?: number;
}

export function readPreviews(raw: unknown): Omit<VoicePreviews, 'charged'> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { previews?: unknown; text?: unknown };
  const previews: VoicePreview[] = [];
  for (const p of Array.isArray(r.previews) ? r.previews : []) {
    const x = (p ?? {}) as { generated_voice_id?: unknown; audio_base_64?: unknown; media_type?: unknown; duration_secs?: unknown };
    if (typeof x.generated_voice_id !== 'string' || typeof x.audio_base_64 !== 'string') continue;
    const type = typeof x.media_type === 'string' && /^audio\/[\w.+-]+$/.test(x.media_type) ? x.media_type : 'audio/mpeg';
    const secs = Number(x.duration_secs);
    previews.push({ id: x.generated_voice_id, audio: `data:${type};base64,${x.audio_base_64}`, seconds: Number.isFinite(secs) ? secs : null });
  }
  return { previews, text: typeof r.text === 'string' ? r.text : '' };
}

/** Three previews of a new voice from her description. */
export async function designPreviews(description: string): Promise<VoicePreviews> {
  const words = description.trim();
  if (words.length < 20) throw new ImageGenError('Describe the voice in at least 20 characters.');
  if (words.length > 1000) throw new ImageGenError('Keep the description to 1,000 characters.');
  const resp = await elevenRequest('/text-to-voice/design', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice_description: words, model_id: DESIGN_MODEL, auto_generate_text: true }),
    signal: AbortSignal.timeout(180_000),
  }, 'voice design');
  const out = readPreviews(await resp.json().catch(() => ({})));
  if (!out.previews.length) throw new ImageGenError('ElevenLabs made no previews for that description.');
  const charged = chargedCredits(resp);
  return { ...out, ...(charged === undefined ? {} : { charged }) };
}

/** Three previews of a voice she already has, changed the way she says. */
export async function remixPreviews(voice: string, change: string): Promise<VoicePreviews> {
  const words = change.trim();
  if (words.length < 5) throw new ImageGenError('Say how the voice should change, in at least 5 characters.');
  if (words.length > 1000) throw new ImageGenError('Keep the change to 1,000 characters.');
  const id = chatVoiceId(voice);
  const resp = await elevenRequest(`/text-to-voice/${encodeURIComponent(id)}/remix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice_description: words, model_id: DESIGN_MODEL, auto_generate_text: true }),
    signal: AbortSignal.timeout(180_000),
  }, 'voice remix');
  const out = readPreviews(await resp.json().catch(() => ({})));
  if (!out.previews.length) throw new ImageGenError('ElevenLabs made no previews for that change.');
  const charged = chargedCredits(resp);
  return { ...out, ...(charged === undefined ? {} : { charged }) };
}

/** The description a saved voice keeps: ElevenLabs asks for 20 to 1,000 characters. */
export function savedDescription(description: string, remixOf?: string): string {
  const words = description.trim();
  const full = remixOf ? `Remix of ${remixOf}: ${words}` : words;
  return (full.length >= 20 ? full : `${full} (a Studio voice)`).slice(0, 1000);
}

/** Saves one preview as a Studio voice. Always a new voice. */
export async function saveDesignedVoice(input: { name: string; description: string; generatedId: string; remixOf?: string }): Promise<DesignedVoice> {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new ImageGenError('Give the voice a name first.');
  if (!/^[\w-]{4,200}$/.test(input.generatedId)) throw new ImageGenError('Make the previews again, then save one.');
  const description = savedDescription(input.description, input.remixOf);
  const resp = await elevenRequest('/text-to-voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice_name: name, voice_description: description, generated_voice_id: input.generatedId, labels: { [STUDIO_LABEL]: 'yes' } }),
    signal: AbortSignal.timeout(60_000),
  }, 'saving the voice');
  const v = (await resp.json().catch(() => ({}))) as { voice_id?: unknown };
  if (typeof v.voice_id !== 'string') throw new ImageGenError('ElevenLabs saved nothing it could name.');
  return { id: `${STUDIO_VOICE_PREFIX}${v.voice_id}`, name, description };
}

/** The name a voice goes by, for a remix's description: a chat voice by its name. */
export function voiceDisplayName(voice: string, studio: DesignedVoice[] = []): string {
  if (voice.startsWith(STUDIO_VOICE_PREFIX)) return studio.find((v) => v.id === voice)?.name ?? 'a Studio voice';
  return listStudioVoices().find((v) => v.id === voice)?.name ?? voice;
}

// ─── Dialogue ────────────────────────────────────────────────────────

/** Refuses a dialogue ElevenLabs would refuse, before it queues. */
export function checkDialogue(lines: SoundSetup['lines']): void {
  if (!lines?.length) throw new ImageGenError('Write at least one line first.');
  const chars = lines.reduce((t, l) => t + l.text.length, 0);
  if (chars > MAX_DIALOGUE_CHARS) throw new ImageGenError(`That is ${chars} characters; ElevenLabs takes about ${MAX_DIALOGUE_CHARS.toLocaleString()} a take. Split it into two.`);
  const voices = new Set(lines.map((l) => l.voice));
  if (voices.size > MAX_DIALOGUE_VOICES) throw new ImageGenError(`A dialogue takes up to ${MAX_DIALOGUE_VOICES} voices.`);
  for (const l of lines) chatVoiceId(l.voice); // every voice set up, before it queues
}

export async function makeDialogue(setup: SoundSetup): Promise<GenerateResult> {
  const start = elevenNow();
  checkDialogue(setup.lines);
  const inputs = setup.lines!.map((l) => ({ text: l.text, voice_id: chatVoiceId(l.voice) }));
  const resp = await elevenRequest('/text-to-dialogue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ inputs, model_id: DIALOGUE_MODEL }),
    signal: AbortSignal.timeout(300_000),
  }, 'dialogue');
  return fileSound(resp, { ...setup, engine: 'elevenlabs', tool: DIALOGUE_MODEL }, setup.lines![0].text, DIALOGUE_MODEL, start);
}
