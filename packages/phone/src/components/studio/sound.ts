// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Sound side's plain logic: what each room sends, how a price reads, and
// which side of the gallery a file belongs to. Kept apart from the screens so
// it can be tested.

export type StudioSide = 'visual' | 'sound';
export type SoundRoomTab = 'song' | 'music' | 'effects' | 'video' | 'voices' | 'lab' | 'gallery';
export type SoundRoom = 'song' | 'music' | 'effects' | 'video' | 'say' | 'change' | 'dialogue' | LabTool;

/** One line of a Dialogue: whose voice, and the words. */
export interface DialogueLine { voice: string; text: string }

/** ElevenLabs takes about this many characters in one dialogue take. */
export const DIALOGUE_MAX_CHARS = 2000;

/** Audio Lab's tools. */
export type LabTool = 'clean' | 'split' | 'transcribe' | 'align';
export const LAB_TOOLS: LabTool[] = ['clean', 'split', 'transcribe', 'align'];

/** One word with its time in the file, in seconds. */
export interface SoundWord { text: string; start: number; end: number; speaker?: string }

/** What Audio Lab wrote out (speech) or timed (lyrics) for one file. */
export interface SoundWords { text: string; words: SoundWord[]; model: string; at: string; charged?: number }
export interface SoundWordsSet { speech?: SoundWords; lyrics?: SoundWords }

/** How one Sound result was made (the backend's SoundSetup). */
export interface SoundSetup {
  room: SoundRoom;
  engine: 'openart' | 'elevenlabs';
  tool?: string;
  prompt?: string;
  lyrics?: string;
  duration?: number;
  variants?: number;
  videoKind?: 'sound' | 'music' | 'sfx' | 'dub';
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
  /** Audio Lab: the Library file it works on. */
  source?: string;
  /** Audio Lab, Split a song: how many parts. */
  stems?: 2 | 6;
  /** Voices, Dialogue: each line and whose voice says it. */
  lines?: DialogueLine[];
  /** Video Audio, Dub: the languages picked (OpenArt's codes). */
  languages?: string[];
  /** Video Audio, Dub: false turns lip sync off. */
  lipsync?: boolean;
  /** A dubbed video's own language. */
  language?: string;
  /** Video Audio's Timing, as OpenArt takes it. Seconds. */
  segments?: Array<{ start: number; end?: number; prompt: string; label?: string }>;
}

/** One row of the Timing drawer, as she types it: a time like 0:05, the
 *  words, and for Music an optional section name. */
export interface TimingRow { time: string; prompt: string; label: string }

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

/** A voice for Say it, Change it and Dialogue. Chat voices go by name
 *  (a companion's id); Studio voices she designed go by studio:<id>. */
export interface StudioVoice { id: string; name: string; ready: boolean; studio?: boolean; description?: string; preview?: string | null }

/** Everything a room's controls hold. */
export interface SoundForm {
  prompt: string;
  lyrics: string;
  sfxPrompt: string;
  /** Null: the room's default (or, for ElevenLabs effects, its own pick). */
  duration: number | null;
  variants: number;
  engine: 'openart' | 'elevenlabs';
  videoKind: 'sound' | 'music' | 'sfx' | 'dub';
  /** Dub: languages ticked, none to start; lip sync on unless turned off. */
  languages: string[];
  lipsync: boolean;
  /** Timing rows for the scoring pills. */
  timing: TimingRow[];
  sourceVideo: string;
  voiceMode: 'say' | 'change' | 'design' | 'dialogue';
  /** Design: a new voice, or a remix of the picked voice. */
  designMode: 'new' | 'remix';
  /** Dialogue's lines, in order. */
  lines: DialogueLine[];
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
  /** Audio Lab: which tool, the Library file picked (or '' for the upload), and parts for Split. */
  labTool: LabTool;
  source: string;
  stems: 2 | 6;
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
      if (f.videoKind === 'dub') {
        if (!f.languages.length) return null;
        return { room, engine: 'openart', videoKind: 'dub', sourceVideo: f.sourceVideo, languages: [...f.languages], ...(f.lipsync ? {} : { lipsync: false }) };
      }
      const timing = timingSegments(f.timing, f.videoKind);
      if (timing.error) return null;
      const setup: SoundSetup = { room, engine: 'openart', videoKind: f.videoKind, sourceVideo: f.sourceVideo, variants };
      if (timing.segments?.length) setup.segments = timing.segments;
      if (prompt) setup.prompt = prompt;
      if (f.videoKind === 'sound' && f.sfxPrompt.trim()) setup.sfxPrompt = f.sfxPrompt.trim();
      if (f.videoKind !== 'sfx' && !f.keepSpeech) setup.keepSpeech = false;
      if (f.format !== 'mp3') setup.format = f.format;
      return setup;
    }
    case 'lab': {
      const from = f.source ? { source: f.source } : f.recording ? { recording: f.recording } : null;
      if (!from) return null;
      if (f.labTool === 'align') {
        const lyrics = f.lyrics.trim();
        return lyrics ? { room: 'align', engine: 'elevenlabs', ...from, lyrics } : null;
      }
      return { room: f.labTool, engine: 'elevenlabs', ...from, ...(f.labTool === 'split' ? { stems: f.stems } : {}) };
    }
    case 'voices': {
      if (f.voiceMode === 'design') return null; // previews, not a take: no Make
      if (f.voiceMode === 'dialogue') {
        const lines = f.lines.map((l) => ({ voice: l.voice, text: l.text.trim() })).filter((l) => l.voice && l.text);
        return lines.length ? { room: 'dialogue', engine: 'elevenlabs', lines } : null;
      }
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
export function gallerySides(item: { mediaType?: string; sound?: SoundSetup | null; words?: SoundWordsSet | null }): StudioSide[] {
  if (item.mediaType === 'audio') return ['sound'];
  if (item.sound || item.words?.speech || item.words?.lyrics) return ['visual', 'sound'];
  return ['visual'];
}

/** The Sound tab a saved setup reopens in. */
export function soundTabFor(setup: SoundSetup): Exclude<SoundRoomTab, 'gallery'> {
  if (setup.room === 'say' || setup.room === 'change' || setup.room === 'dialogue') return 'voices';
  if ((LAB_TOOLS as string[]).includes(setup.room)) return 'lab';
  return setup.room as Exclude<SoundRoomTab, 'gallery'>;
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
    'Bossa nova guitar, warm and slow',
  ],
  effects: [
    'Rain on a tin roof, distant thunder',
    'A door slamming in an empty hall',
    'A crowd cheering in an arena',
    'A quick whoosh for a transition',
    'Glass breaking on a tile floor',
    'Footsteps on a wooden floor',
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
export function settingsChips(room: SoundRoom | 'voices' | 'lab', form: SoundForm, lengthLabel: string | null, hasTakes: boolean): string[] {
  const openartFormat = (room === 'music' && form.engine === 'openart') || (room === 'video' && form.videoKind !== 'dub') || (room === 'effects' && form.engine === 'openart');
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
    room === 'video' && form.videoKind !== 'sfx' && form.videoKind !== 'dub' && !form.keepSpeech ? 'No speech' : null,
    room === 'video' && form.videoKind === 'dub' && form.languages.length ? `${form.languages.length} language${form.languages.length === 1 ? '' : 's'}` : null,
    room === 'video' && form.videoKind === 'dub' && !form.lipsync ? 'No lip sync' : null,
    room === 'video' && form.videoKind !== 'dub' && filledRows(form.timing).length ? `${filledRows(form.timing).length} timed moment${filledRows(form.timing).length === 1 ? '' : 's'}` : null,
    room === 'lab' && form.labTool === 'split' ? `${form.stems} parts` : null,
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
export type SoundView = 'music' | 'voices' | 'effects' | 'video' | 'lab' | 'library';
export type SoundWorkspace = SoundView;

/** The workspace row, in order. */
export const SOUND_WORKSPACES: Array<{ view: SoundWorkspace; name: string; tab: string; line: string }> = [
  { view: 'music', name: 'Music', tab: 'Music', line: 'Songs and instrumentals' },
  { view: 'voices', name: 'Voices', tab: 'Voices', line: 'Say a line or change your voice' },
  { view: 'effects', name: 'Effects', tab: 'Effects', line: 'Sound effects and ambience' },
  { view: 'video', name: 'Video Audio', tab: 'Video', line: 'Score a video with music and effects' },
  { view: 'lab', name: 'Audio Lab', tab: 'Lab', line: 'Clean a voice, split a song, write out words, time lyrics' },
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

export type SoundToolKey = 'song' | 'music' | 'effects' | 'say' | 'change' | 'design' | 'dialogue' | 'video-sound' | 'video-music' | 'video-sfx' | 'video-dub' | LabTool;

/** The tool pills across the top of each workspace. */
export const WORKSPACE_TOOLS: Record<Exclude<SoundWorkspace, 'library'>, Array<{ key: SoundToolKey; label: string }>> = {
  music: [{ key: 'song', label: 'Song' }, { key: 'music', label: 'Instrumental' }],
  voices: [{ key: 'say', label: 'Say it' }, { key: 'change', label: 'Change it' }, { key: 'design', label: 'Design' }, { key: 'dialogue', label: 'Dialogue' }],
  effects: [{ key: 'effects', label: 'Sound effect' }],
  video: [{ key: 'video-sound', label: 'Music + effects' }, { key: 'video-music', label: 'Music' }, { key: 'video-sfx', label: 'Effects' }, { key: 'video-dub', label: 'Dub' }],
  lab: [{ key: 'clean', label: 'Clean a voice' }, { key: 'split', label: 'Split a song' }, { key: 'transcribe', label: 'Speech to text' }, { key: 'align', label: 'Time lyrics' }],
};

/** The tool that's on, from the room and the form. */
export function activeTool(room: Exclude<SoundRoomTab, 'gallery'>, form: Pick<SoundForm, 'voiceMode' | 'videoKind'> & Partial<Pick<SoundForm, 'labTool'>>): SoundToolKey {
  if (room === 'voices') return form.voiceMode;
  if (room === 'lab') return form.labTool ?? 'clean';
  if (room === 'video') return `video-${form.videoKind}` as SoundToolKey;
  return room;
}

/** A take's separate tracks: the files of the same run kept for its Tracks
 *  drawer (Video Audio's music, effects and speech; every part of a split
 *  song, the one playing included). */
export function tracksFor<T extends { id: string; sound?: SoundSetup }>(take: T | null | undefined, items: T[]): T[] {
  const run = take?.sound?.run;
  if (!run || take?.sound?.part === 'track') return [];
  return items.filter((i) => i.sound?.run === run && (i.sound.part === 'track' || (!!i.sound.track && i.sound.room === 'split')));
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

// ─── Pass 3: Audio Lab's words ───────────────────────────────────────

/** The newest finished Sound run's file in the job list (newest first), so
 *  the stage can bring up the file a Lab run worked on, even an old one. */
export function latestSoundResult(jobs: Array<{ status?: unknown; sound?: unknown; filename?: unknown }>): string | null {
  const done = jobs.find((j) => j.sound && j.status === 'completed' && typeof j.filename === 'string');
  return done ? (done.filename as string) : null;
}

/** A transcript as lines by speaker, the way it reads aloud. One line when
 *  ElevenLabs named no speakers. */
export function speakerLines(w: SoundWords): Array<{ speaker: string | null; text: string }> {
  if (!w.words.some((x) => x.speaker)) return [{ speaker: null, text: w.text }];
  const out: Array<{ speaker: string | null; text: string }> = [];
  for (const word of w.words) {
    const who = word.speaker ?? null;
    const last = out[out.length - 1];
    if (last && last.speaker === who) last.text += ` ${word.text}`;
    else out.push({ speaker: who, text: word.text });
  }
  return out;
}

/** Plain text to copy: the transcript by speaker, or the lyrics as given. */
export function wordsCopyText(w: SoundWords, kind: 'speech' | 'lyrics'): string {
  if (kind === 'lyrics') return w.text;
  return speakerLines(w).map((l) => (l.speaker ? `${l.speaker}: ${l.text}` : l.text)).join('\n');
}

function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

/** Captions for timed lyrics: one caption per line she pasted, timed from
 *  its first word to its last. When the words don't line up with her lines,
 *  falls back to 7 words a caption. */
export function lyricsToSrt(w: SoundWords): string {
  const lines = w.text.split('\n').map((l) => l.trim()).filter((l) => l && !/^\[.*\]$/.test(l));
  const counts = lines.map((l) => l.split(/\s+/).filter(Boolean).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const cues: Array<{ start: number; end: number; text: string }> = [];
  if (total === w.words.length && total > 0) {
    let i = 0;
    lines.forEach((line, n) => {
      const group = w.words.slice(i, i + counts[n]);
      i += counts[n];
      cues.push({ start: group[0].start, end: group[group.length - 1].end, text: line });
    });
  } else {
    for (let i = 0; i < w.words.length; i += 7) {
      const group = w.words.slice(i, i + 7);
      cues.push({ start: group[0].start, end: group[group.length - 1].end, text: group.map((x) => x.text).join(' ') });
    }
  }
  return cues.map((c, n) => `${n + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

// ─── Pass 3: Voices ──────────────────────────────────────────────────

/** Characters in a dialogue, against ElevenLabs' ~2,000 a take. */
export function dialogueChars(lines: DialogueLine[]): number {
  return lines.reduce((t, l) => t + l.text.trim().length, 0);
}

/** The voice picker's groups: the chat's voices, the Studio voices she
 *  keeps showing, and the ones she hid (hidden only from Studio's list). */
export function voiceGroups(chat: StudioVoice[], studio: StudioVoice[], hidden: string[]): { chat: StudioVoice[]; studio: StudioVoice[]; hidden: StudioVoice[] } {
  const off = new Set(hidden);
  return { chat, studio: studio.filter((v) => !off.has(v.id)), hidden: studio.filter((v) => off.has(v.id)) };
}

/** Hide or show one Studio voice, keeping the rest of the hidden list. */
export function toggleHidden(hidden: string[], id: string, hide: boolean): string[] {
  const rest = hidden.filter((h) => h !== id);
  return hide ? [...rest, id] : rest;
}

// ─── Pass 3: Dub and Timing ──────────────────────────────────────────

/** Dub's languages, OpenArt's codes, a few common ones first, all 24. */
export const DUB_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: 'pt_br', name: 'Português (Brasil)' }, { code: 'en', name: 'English' }, { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' }, { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português (Portugal)' }, { code: 'es_419', name: 'Español (Latinoamérica)' }, { code: 'de', name: 'Deutsch' },
  { code: 'zh_cn', name: '中文 (简体)' }, { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' }, { code: 'ru', name: 'Русский' },
  { code: 'th', name: 'ไทย' }, { code: 'ar', name: 'العربية' }, { code: 'tr', name: 'Türkçe' }, { code: 'vi', name: 'Tiếng Việt' },
  { code: 'id', name: 'Bahasa Indonesia' }, { code: 'hi', name: 'हिन्दी' }, { code: 'ta', name: 'தமிழ்' }, { code: 'gu', name: 'ગુજરાતી' },
  { code: 'kn', name: 'ಕನ್ನಡ' }, { code: 'ml', name: 'മലയാളം' }, { code: 'pa_in', name: 'ਪੰਜਾਬੀ' }, { code: 'sd_in', name: 'سنڌي' },
];
/** How many of DUB_LANGUAGES show first, above the rest. */
export const DUB_TOP = 5;

/** A typed time in seconds: 5, 0:05, 1:02.5. Null when it isn't one. */
export function parseTime(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const secs = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  if (m[1] && Number(m[2]) >= 60) return null;
  return Number.isFinite(secs) ? secs : null;
}

/** m:ss for a time in seconds, for filling the next row. */
export function formatTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.round((secs - m * 60) * 10) / 10;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function filledRows(rows: TimingRow[]): TimingRow[] {
  return rows.filter((r) => r.prompt.trim() || r.time.trim());
}

/** Timing rows as OpenArt's segments, with the same rules the house checks:
 *  effects run back to back from 0 (each row says until when); music
 *  changes from each row's time, the first at 0, rows 5 seconds apart or
 *  more. An error says which row to fix. */
export function timingSegments(rows: TimingRow[], kind: 'sound' | 'music' | 'sfx'): { segments?: NonNullable<SoundSetup['segments']>; error?: string } {
  const filled = filledRows(rows);
  if (!filled.length) return {};
  if (filled.length > 30) return { error: 'Timing takes up to 30 rows.' };
  const out: NonNullable<SoundSetup['segments']> = [];
  let prevEnd = 0;
  let prevStart = -Infinity;
  for (const [i, r] of filled.entries()) {
    const words = r.prompt.trim();
    if (!words) return { error: `Row ${i + 1} needs its words.` };
    if (words.length > 200) return { error: `Row ${i + 1} is over 200 characters.` };
    if (kind === 'music') {
      const start = i === 0 ? 0 : parseTime(r.time);
      if (start === null) return { error: `Row ${i + 1} needs a time, like 0:10.` };
      if (i > 0 && start < prevStart + 5) return { error: `Row ${i + 1} has to start 5 seconds or more after row ${i}.` };
      out.push({ start, prompt: words, ...(r.label && r.label !== 'none' ? { label: r.label } : {}) });
      prevStart = start;
    } else {
      const end = parseTime(r.time);
      if (end === null) return { error: `Row ${i + 1} needs a time, like 0:05.` };
      if (end <= prevEnd) return { error: `Row ${i + 1} has to end after ${formatTime(prevEnd)}.` };
      out.push({ start: prevEnd, end, prompt: words });
      prevEnd = end;
    }
  }
  return { segments: out };
}

// ─── Pass 3: Audition ────────────────────────────────────────────────

/** The key an idea tile's sample goes by; the house works it out the same way. */
export function auditionKey(prompt: string): string {
  return prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/** The samples a room's tiles can play: only Effects and Instrumental have them. */
export function tileSamples(room: string, ideas: string[], samples: Record<string, string>): Record<string, string> {
  if (room !== 'effects' && room !== 'music') return {};
  const out: Record<string, string> = {};
  for (const idea of ideas) { const url = samples[auditionKey(idea)]; if (url) out[idea] = url; }
  return out;
}

export interface AuditionQuote { credits: number; count: number; balance: number | null; issues: string[] }

/** The Make samples card's price line, from OpenArt's own quote. */
export function auditionLine(q: AuditionQuote): string {
  if (q.issues.length) return `OpenArt says: ${q.issues.join('; ')}`;
  const left = q.balance !== null ? ` · you'll have ${(q.balance - q.credits).toLocaleString()} left` : '';
  return `${q.count} sample${q.count === 1 ? '' : 's'} · ${q.credits.toLocaleString()} ✦, OpenArt's exact quote${left}`;
}
