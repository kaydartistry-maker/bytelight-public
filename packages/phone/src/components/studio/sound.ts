// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Sound side's plain logic: what each room sends, how a price reads, and
// which side of the gallery a file belongs to. Kept apart from the screens so
// it can be tested.

export type StudioSide = 'visual' | 'sound';
export type SoundRoomTab = 'song' | 'music' | 'effects' | 'video' | 'voices' | 'gallery';
export type SoundRoom = 'song' | 'music' | 'effects' | 'video' | 'say' | 'change';

/** How one Sound result was made (the backend's SoundSetup). */
export interface SoundSetup {
  room: SoundRoom;
  engine: 'openart' | 'elevenlabs';
  tool?: string;
  prompt?: string;
  lyrics?: string;
  duration?: number;
  variants?: number;
  videoKind?: 'sound' | 'music' | 'sfx';
  sourceVideo?: string;
  sfxPrompt?: string;
  voice?: string;
  recording?: string;
  part?: 'video' | 'audio';
  /** What the provider says the run really cost, in its credits. */
  charged?: number;
}

export interface StudioVoice { id: string; name: string; ready: boolean }

/** Everything a room's controls hold. */
export interface SoundForm {
  prompt: string;
  lyrics: string;
  sfxPrompt: string;
  /** Null: the room's default (or, for ElevenLabs effects, its own pick). */
  duration: number | null;
  variants: number;
  engine: 'openart' | 'elevenlabs';
  videoKind: 'sound' | 'music' | 'sfx';
  sourceVideo: string;
  voiceMode: 'say' | 'change';
  voice: string;
  recording: string;
  recordingName: string;
  recordingSeconds: number | null;
}

export type SoundPrice =
  | { engine: 'openart'; credits: number | null; balance: number | null; affordable: boolean | null; issues?: string[] }
  | { engine: 'elevenlabs'; estimate: true; credits: number; basis: string; balance: number | null };

/** Length limits per tool, in seconds, from OpenArt's forms. ElevenLabs
 *  effects run 0.5 to 30 seconds. */
export const LENGTHS: Record<string, { min: number; max: number; step: number; fallback: number }> = {
  'text-to-song': { min: 10, max: 360, step: 5, fallback: 60 },
  'text-to-music': { min: 5, max: 360, step: 5, fallback: 60 },
  'text-to-sfx': { min: 0.5, max: 180, step: 0.5, fallback: 8 },
  'eleven-sfx': { min: 0.5, max: 30, step: 0.5, fallback: 5 },
};

/** The setup a room sends, or null while it is missing what it needs. */
export function buildSoundSetup(room: Exclude<SoundRoomTab, 'gallery'>, f: SoundForm): SoundSetup | null {
  const prompt = f.prompt.trim();
  const variants = Math.min(3, Math.max(1, Math.round(f.variants || 1)));
  switch (room) {
    case 'song':
    case 'music': {
      if (!prompt) return null;
      const setup: SoundSetup = { room, engine: 'openart', prompt, variants };
      if (f.duration !== null) setup.duration = f.duration;
      if (room === 'song' && f.lyrics.trim()) setup.lyrics = f.lyrics.trim();
      return setup;
    }
    case 'effects': {
      if (!prompt) return null;
      const setup: SoundSetup = { room, engine: f.engine, prompt };
      if (f.engine === 'openart') setup.variants = variants;
      if (f.duration !== null) setup.duration = f.duration;
      return setup;
    }
    case 'video': {
      if (!f.sourceVideo) return null;
      const setup: SoundSetup = { room, engine: 'openart', videoKind: f.videoKind, sourceVideo: f.sourceVideo, variants };
      if (prompt) setup.prompt = prompt;
      if (f.videoKind === 'sound' && f.sfxPrompt.trim()) setup.sfxPrompt = f.sfxPrompt.trim();
      return setup;
    }
    case 'voices': {
      if (!f.voice) return null;
      if (f.voiceMode === 'say') return prompt ? { room: 'say', engine: 'elevenlabs', prompt, voice: f.voice } : null;
      return f.recording ? { room: 'change', engine: 'elevenlabs', recording: f.recording, voice: f.voice } : null;
    }
  }
}

/** The line under Make: OpenArt's price, or the ElevenLabs estimate. */
/** Whether a price is OpenArt's exact quote or our own ElevenLabs estimate,
 *  so the two never look the same. Null when there is no figure to show. */
export function priceKind(p: SoundPrice | null | undefined): 'quote' | 'estimate' | null {
  if (!p) return null;
  if (p.engine === 'elevenlabs') return 'estimate';
  return p.credits === null || p.issues?.length ? null : 'quote';
}

export function priceLine(p: SoundPrice): string {
  if (p.engine === 'elevenlabs') {
    const left = p.balance !== null ? ` · ${p.balance.toLocaleString()} left on ElevenLabs` : '';
    return `About ${p.credits.toLocaleString()} credits (estimate, from ${p.basis})${left}`;
  }
  if (p.issues?.length) return `OpenArt says: ${p.issues.join('; ')}`;
  if (p.credits === null) return 'OpenArt gave no price for these settings.';
  if (p.affordable === false) {
    return `Costs ${p.credits.toLocaleString()} ✦ · not enough credits${p.balance !== null ? ` (you have ${p.balance.toLocaleString()})` : ''}`;
  }
  const left = p.balance !== null ? ` · you'll have ${(p.balance - p.credits).toLocaleString()} left` : '';
  return `Costs ${p.credits.toLocaleString()} ✦, OpenArt's exact quote${left}`;
}

/** Which sides of the gallery a file shows on. Sound files show on Sound;
 *  a video the Sound side scored shows on both; everything else on Visual. */
export function gallerySides(item: { mediaType?: string; sound?: SoundSetup | null }): StudioSide[] {
  if (item.mediaType === 'audio') return ['sound'];
  if (item.sound) return ['visual', 'sound'];
  return ['visual'];
}

/** The Sound tab a saved setup reopens in. */
export function soundTabFor(setup: SoundSetup): Exclude<SoundRoomTab, 'gallery'> {
  return setup.room === 'say' || setup.room === 'change' ? 'voices' : setup.room;
}

const SIDE_KEY = 'bytelight-studio-side';

/** Studio reopens on the side she used last. */
export function loadStudioSide(storage: Pick<Storage, 'getItem'> | null = safeStorage()): StudioSide {
  try { return storage?.getItem(SIDE_KEY) === 'sound' ? 'sound' : 'visual'; } catch { return 'visual'; }
}

export function saveStudioSide(side: StudioSide, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try { storage?.setItem(SIDE_KEY, side); } catch { /* private mode */ }
}

function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** The short cost for the pill beside Settings. */
export function pricePill(p: SoundPrice): string {
  if (p.engine === 'elevenlabs') return `~${p.credits.toLocaleString()} credits`;
  if (p.issues?.length) return 'Check settings';
  if (p.credits === null) return 'No price';
  return `${p.credits.toLocaleString()} ✦`;
}

/** Tap-to-fill starting ideas for each room. Voices has none: the line is hers. */
export const STARTERS: Record<'song' | 'music' | 'effects' | 'video', string[]> = {
  song: [
    'Upbeat pop anthem with a bright vocal',
    'Slow R&B love song, warm and late night',
    'Bossa nova, soft guitar, breathy vocal',
    'Fast, loud punk rock, shouted vocals',
    'Acoustic ballad, just guitar and voice',
  ],
  music: [
    'Lo-fi beat with soft piano',
    'Cinematic strings that build and soar',
    'Funky bass groove with tight drums',
    'Dreamy ambient synth pads',
    'Electro-funk, horns, heavy groove',
  ],
  effects: [
    'Rain on a tin roof, distant thunder',
    'A door slamming in an empty hall',
    'A crowd cheering in an arena',
    'A quick whoosh for a transition',
    'Glass breaking on a tile floor',
  ],
  video: [
    'Warm acoustic track that builds slowly',
    'Tense, then a big release',
    'Playful and bouncy',
    'Dreamy and soft',
  ],
};

export interface QueuedSoundJob { id: string; status: 'pending' | 'running'; prompt: string }

/** The Sound runs waiting or running in Studio's one queue, in the order
 *  they'll run (the job list comes newest first). */
export function soundJobsInQueue(jobs: Array<{ id?: unknown; status?: unknown; prompt?: unknown; sound?: unknown }>): QueuedSoundJob[] {
  return jobs
    .filter((j) => j.sound && (j.status === 'pending' || j.status === 'running') && typeof j.id === 'string')
    .map((j) => ({ id: j.id as string, status: j.status as 'pending' | 'running', prompt: typeof j.prompt === 'string' ? j.prompt : '' }))
    .reverse()
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'running' ? -1 : 1));
}

const VIDEO_KIND_CHIP: Record<SoundForm['videoKind'], string> = { sound: 'Music + effects', music: 'Music', sfx: 'Effects' };

/** The settings shown in full under the prompt box, one chip each. */
export function settingsChips(room: SoundRoom | 'voices', form: SoundForm, lengthLabel: string | null, hasTakes: boolean): string[] {
  return [
    room === 'effects' ? (form.engine === 'openart' ? 'OpenArt' : 'ElevenLabs') : null,
    room === 'video' ? VIDEO_KIND_CHIP[form.videoKind] : null,
    lengthLabel,
    hasTakes ? `${form.variants} take${form.variants === 1 ? '' : 's'}` : null,
  ].filter((part): part is string => !!part);
}

/** The line under a take: which room, which provider, and what it really cost when the provider said. */
export function takeCaption(sound: SoundSetup | undefined, backend: string | undefined, roomName: string): string {
  const parts = [roomName, backend === 'elevenlabs' ? 'ElevenLabs' : 'OpenArt'];
  if (typeof sound?.charged === 'number') parts.push(`${sound.charged.toLocaleString()} credits charged`);
  return parts.join(' · ');
}
