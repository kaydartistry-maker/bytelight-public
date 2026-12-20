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
  part?: 'video' | 'audio' | 'track';
  /** A separate track's name: Music, Effects, Speech, or Track. */
  track?: string;
  /** Ties the files of one Video Audio run together. */
  run?: string;
  /** What the provider says the run really cost, in its credits. */
  charged?: number;
  /** OpenArt file type, when not mp3. */
  format?: SoundFormat;
  /** ElevenLabs effects: loop seamlessly. */
  loop?: boolean;
  /** ElevenLabs effects: how closely it follows the words, 0 to 1 (0.3 when unset). */
  influence?: number;
  /** Change it: speech or singing (speech when unset). */
  changeMode?: 'speech' | 'singing';
  /** Change it: semitones up or down, -24 to 24. */
  pitch?: number;
  /** Change it: clean the recording first. */
  denoise?: boolean;
  /** Video tools: false to drop the video's own speech (kept when unset). */
  keepSpeech?: boolean;
  /** ElevenLabs Music: the section plan she previewed (and maybe edited). */
  plan?: MusicPlan;
}

/** ElevenLabs Music's section plan, as the house sends it. */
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

export type SoundFormat = 'mp3' | 'wav' | 'm4a';

/** The settings that came out of hiding in Pass 2, at their defaults. */
export const EXTRA_DEFAULTS = {
  format: 'mp3' as SoundFormat,
  loop: false,
  influence: 0.3,
  changeMode: 'speech' as 'speech' | 'singing',
  pitch: 0,
  denoise: false,
  keepSpeech: true,
};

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
  format: SoundFormat;
  loop: boolean;
  influence: number;
  changeMode: 'speech' | 'singing';
  pitch: number;
  denoise: boolean;
  keepSpeech: boolean;
  /** ElevenLabs Music: the previewed plan, until she clears it. */
  plan: MusicPlan | null;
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
  'eleven-music': { min: 3, max: 600, step: 5, fallback: 60 },
};

/** The setup a room sends, or null while it is missing what it needs. */
export function buildSoundSetup(room: Exclude<SoundRoomTab, 'gallery'>, f: SoundForm): SoundSetup | null {
  const prompt = f.prompt.trim();
  const variants = Math.min(3, Math.max(1, Math.round(f.variants || 1)));
  switch (room) {
    case 'song':
    case 'music': {
      if (f.engine === 'elevenlabs') {
        if (!prompt && !f.plan) return null;
        const setup: SoundSetup = { room, engine: 'elevenlabs' };
        if (prompt) setup.prompt = prompt;
        if (f.plan) setup.plan = f.plan;
        else if (f.duration !== null) setup.duration = f.duration;
        return setup;
      }
      if (!prompt) return null;
      const setup: SoundSetup = { room, engine: 'openart', prompt, variants };
      if (f.duration !== null) setup.duration = f.duration;
      if (room === 'song' && f.lyrics.trim()) setup.lyrics = f.lyrics.trim();
      if (room === 'music' && f.format !== 'mp3') setup.format = f.format;
      return setup;
    }
    case 'effects': {
      if (!prompt) return null;
      const setup: SoundSetup = { room, engine: f.engine, prompt };
      if (f.engine === 'openart') setup.variants = variants;
      if (f.duration !== null) setup.duration = f.duration;
      if (f.engine === 'openart' && f.format !== 'mp3') setup.format = f.format;
      if (f.engine === 'elevenlabs' && f.loop) setup.loop = true;
      if (f.engine === 'elevenlabs' && f.influence !== EXTRA_DEFAULTS.influence) setup.influence = f.influence;
      return setup;
    }
    case 'video': {
      if (!f.sourceVideo) return null;
      const setup: SoundSetup = { room, engine: 'openart', videoKind: f.videoKind, sourceVideo: f.sourceVideo, variants };
      if (prompt) setup.prompt = prompt;
      if (f.videoKind === 'sound' && f.sfxPrompt.trim()) setup.sfxPrompt = f.sfxPrompt.trim();
      if (f.videoKind !== 'sfx' && !f.keepSpeech) setup.keepSpeech = false;
      if (f.format !== 'mp3') setup.format = f.format;
      return setup;
    }
    case 'voices': {
      if (!f.voice) return null;
      if (f.voiceMode === 'say') return prompt ? { room: 'say', engine: 'elevenlabs', prompt, voice: f.voice } : null;
      if (!f.recording) return null;
      const setup: SoundSetup = { room: 'change', engine: 'elevenlabs', recording: f.recording, voice: f.voice };
      if (f.changeMode === 'singing') setup.changeMode = 'singing';
      if (f.pitch) setup.pitch = Math.max(-24, Math.min(24, Math.round(f.pitch)));
      if (f.denoise) setup.denoise = true;
      return setup;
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

/** The settings shown in full under the prompt box, one chip each. */
export function settingsChips(room: SoundRoom | 'voices', form: SoundForm, lengthLabel: string | null, hasTakes: boolean): string[] {
  const openartFormat = (room === 'music' && form.engine === 'openart') || room === 'video' || (room === 'effects' && form.engine === 'openart');
  const elevenEffects = room === 'effects' && form.engine === 'elevenlabs';
  const changing = room === 'voices' && form.voiceMode === 'change';
  return [
    lengthLabel,
    hasTakes ? `${form.variants} take${form.variants === 1 ? '' : 's'}` : null,
    openartFormat && form.format !== 'mp3' ? form.format.toUpperCase() : null,
    elevenEffects && form.loop ? 'Loop' : null,
    elevenEffects && form.influence !== EXTRA_DEFAULTS.influence ? `Follows words ${form.influence.toFixed(1)}` : null,
    changing && form.changeMode === 'singing' ? 'Singing' : null,
    changing && form.pitch ? `Pitch ${form.pitch > 0 ? '+' : ''}${form.pitch}` : null,
    changing && form.denoise ? 'Noise removed' : null,
    room === 'video' && form.videoKind !== 'sfx' && !form.keepSpeech ? 'No speech' : null,
  ].filter((part): part is string => !!part);
}

/** The line under a take: which room, which provider, and what it really cost when the provider said. */
export function takeCaption(sound: SoundSetup | undefined, backend: string | undefined, roomName: string): string {
  const parts = [roomName, backend === 'elevenlabs' ? 'ElevenLabs' : 'OpenArt'];
  if (typeof sound?.charged === 'number') parts.push(`${sound.charged.toLocaleString()} credits charged`);
  return parts.join(' · ');
}

// ─── Pass 2: the landing page and its workspaces ─────────────────────

/** Where Sound is: a workspace, or Library. */
export type SoundView = 'music' | 'voices' | 'effects' | 'video' | 'library';
export type SoundWorkspace = SoundView;

/** The workspace row, in order.
 *  Audio Lab joins in Pass 3, once it has tools behind it. */
export const SOUND_WORKSPACES: Array<{ view: SoundWorkspace; name: string; tab: string; line: string }> = [
  { view: 'music', name: 'Music', tab: 'Music', line: 'Songs and instrumentals' },
  { view: 'voices', name: 'Voices', tab: 'Voices', line: 'Say a line or change your voice' },
  { view: 'effects', name: 'Effects', tab: 'Effects', line: 'Sound effects and ambience' },
  { view: 'video', name: 'Video Audio', tab: 'Video', line: 'Score a video with music and effects' },
  { view: 'library', name: 'Library', tab: 'Library', line: "Everything you've made" },
];

/** Which workspace a room belongs to. */
export function workspaceFor(tab: SoundRoomTab): SoundWorkspace {
  if (tab === 'song' || tab === 'music') return 'music';
  if (tab === 'gallery') return 'library';
  return tab;
}

/** The room a workspace opens on, keeping the room she was in when it fits. */
export function roomForWorkspace(view: SoundWorkspace, current: SoundRoomTab): SoundRoomTab {
  if (view === 'library') return 'gallery';
  if (view === 'music') return current === 'music' ? 'music' : 'song';
  return view;
}

export type SoundToolKey = 'song' | 'music' | 'effects' | 'say' | 'change' | 'video-sound' | 'video-music' | 'video-sfx';

/** The tool pills across the top of each workspace. */
export const WORKSPACE_TOOLS: Record<Exclude<SoundWorkspace, 'library'>, Array<{ key: SoundToolKey; label: string }>> = {
  music: [{ key: 'song', label: 'Song' }, { key: 'music', label: 'Instrumental' }],
  voices: [{ key: 'say', label: 'Say it' }, { key: 'change', label: 'Change it' }],
  effects: [{ key: 'effects', label: 'Sound effect' }],
  video: [{ key: 'video-sound', label: 'Music + effects' }, { key: 'video-music', label: 'Music' }, { key: 'video-sfx', label: 'Effects' }],
};

/** The tool that's on, from the room and the form. */
export function activeTool(room: Exclude<SoundRoomTab, 'gallery'>, form: Pick<SoundForm, 'voiceMode' | 'videoKind'>): SoundToolKey {
  if (room === 'voices') return form.voiceMode === 'change' ? 'change' : 'say';
  if (room === 'video') return `video-${form.videoKind}` as SoundToolKey;
  return room;
}

/** A take's separate tracks (music, effects, speech): the files of the same
 *  Video Audio run that were kept for its Tracks drawer. */
export function tracksFor<T extends { id: string; sound?: SoundSetup }>(take: T | null | undefined, items: T[]): T[] {
  const run = take?.sound?.run;
  if (!run || take?.sound?.part === 'track') return [];
  return items.filter((i) => i.sound?.part === 'track' && i.sound.run === run);
}

/** A plan section's style words as one editable line, and back. */
export function stylesToText(styles: string[]): string { return styles.join(', '); }
export function textToStyles(text: string): string[] { return text.split(',').map((w) => w.trim()).filter(Boolean); }

/** A plan section's sung lines as text, one per line, and back. */
export function linesToText(lines: string[]): string { return lines.join('\n'); }
export function textToLines(text: string): string[] { return text.split('\n').map((l) => l.trim()).filter(Boolean); }

/** m:ss for a plan section's length. */
export function sectionLength(ms: number): string {
  const secs = Math.round(ms / 1000);
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}
