// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Studio's Sound side: Song, Music, Effects, Video and Voices, each one
// composer card. Idea tiles across the top fill the prompt; one big prompt
// box; a row of small icons above it opens what's folded away (the wand,
// lyrics, the voice, the video, a recording); Settings slides up length,
// takes and engine. Under the box, the cost (OpenArt's own free check, or a
// labeled ElevenLabs estimate) and each setting show in full on chips that
// wrap rather than cut off. Make puts the run in the same queue and
// gallery as pictures. Colors come from the theme only.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Clapperboard, Clock, Eye, EyeOff, FileText, FolderOpen, ListMusic, Loader2, Mic, Music2, Play, Plus, Settings2, Sparkles, Square, Upload, UserRound, Wand2, X,
} from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { ThemeMode } from '../../types';
import { SegmentedControl } from '../../ui';
import { ACCENT_TEXT_COLOR_BY_THEME } from './constants';
import { SheetRow, SoundSheet } from './SoundSheet';
import { StarterRail } from './StarterRail';
import { SoundToolPills } from './SoundToolPills';
import { CompareSheet, InfoButton, ProviderCards, SoundInfoSheet } from './SoundInfo';
import { MusicPlanEditor } from './MusicPlanEditor';
import { infoKeyFor, type InfoKey } from './sound-info';
import { VideoThumb } from './VideoThumb';
import {
  LENGTHS,
  STARTERS,
  tileSamples,
  buildSoundSetup,
  pricePill,
  activeTool,
  EXTRA_DEFAULTS,
  priceKind,
  priceLine,
  settingsChips,
  workspaceFor,
  WORKSPACE_TOOLS,
  LAB_TOOLS,
  DIALOGUE_MAX_CHARS,
  DUB_LANGUAGES,
  DUB_TOP,
  formatTime,
  timingSegments,
  type TimingRow,
  dialogueChars,
  toggleHidden,
  voiceGroups,
  type DialogueLine,
  type LabTool,
  type MusicPlan,
  type SoundToolKey,
  type SoundWorkspace,
  type SoundForm,
  type SoundPrice,
  type SoundRoomTab,
  type SoundSetup,
  type StudioVoice,
} from './sound';

interface LibraryFile { filename: string; url: string; prompt: string | null; mediaType: 'audio' | 'video' }
type Room = Exclude<SoundRoomTab, 'gallery'>;
type Sheet = 'settings' | 'lyrics' | 'voice' | 'video' | 'source' | 'timing' | 'info' | 'compare' | null;

const ROOM_INTRO: Record<Room, { title: string; line: string }> = {
  song: { title: 'Song', line: 'A full song with vocals. Bring your own lyrics or let it write them.' },
  music: { title: 'Music', line: 'Instrumental tracks: beds, loops, scores.' },
  effects: { title: 'Effects', line: 'One-off sounds and ambience, on OpenArt or ElevenLabs.' },
  video: { title: 'Video', line: 'Score one of your Studio videos with music, effects or both.' },
  voices: { title: 'Voices', line: 'Say a line, change a recording, design a voice, or write a dialogue.' },
  lab: { title: 'Audio Lab', line: 'Clean, split, write out or time a sound you already have.' },
};

const PLACEHOLDERS: Record<string, string> = {
  song: 'Describe the song: genre, mood, the voice, the instruments…',
  music: 'Describe the music: genre, mood, tempo, instruments…',
  effects: 'Describe the sound…',
  video: 'Describe the music (or leave it empty and it scores from what it sees)…',
  say: 'Type what they should say…',
  align: 'Paste the exact words, one line per caption…',
  design: 'Describe the voice: age, accent, tone, pace, the feel of it…',
  remix: 'Say how it should change: a little older, more gravel, slower…',
};

/** Dialogue opens with a line for each of the first two chat voices (or one, or none). */
function defaultLines(voices: StudioVoice[]): Array<{ voice: string; text: string }> {
  const ids = voices.slice(0, 2).map((v) => v.id);
  return ids.length ? ids.map((voice) => ({ voice, text: '' })) : [{ voice: '', text: '' }];
}

export function StudioSoundPanel({ colors, themeMode, topSlot, room, start, afterCard, onStarted, onRoom }: {
  colors: ThemeColors;
  themeMode: ThemeMode;
  /** The Studio's side switch and Sound tabs, shown above the room. */
  topSlot: ReactNode;
  room: Room;
  /** Use prompt / Reuse setup / Add sound: fills the room once per nonce. */
  start?: { setup: Partial<SoundSetup>; promptOnly: boolean; nonce: number } | null;
  /** What sits under the composer: the newest take, the queue, recent sounds. */
  afterCard?: ReactNode;
  /** Told the job id when Make starts a run. */
  onStarted?: (jobId: string) => void;
  /** Music's Song and Instrumental pills switch rooms. */
  onRoom?: (room: Room) => void;
}) {
  const [form, setForm] = useState<SoundForm>(() => ({ ...EMPTY_FORM }));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [infoFor, setInfoFor] = useState<InfoKey | null>(null);
  const [price, setPrice] = useState<SoundPrice | null>(null);
  const [priceError, setPriceError] = useState('');
  const [pricing, setPricing] = useState(false);
  const [running, setRunning] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [voices, setVoices] = useState<StudioVoice[] | null>(null);
  const [studioVoices, setStudioVoices] = useState<StudioVoice[]>([]);
  const [hiddenVoices, setHiddenVoices] = useState<string[]>([]);
  const [studioError, setStudioError] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  /** Which Dialogue line the voice sheet is picking for; null for Say it, Change it and Remix. */
  const [voiceFor, setVoiceFor] = useState<number | null>(null);
  const [previews, setPreviews] = useState<{ list: Array<{ id: string; audio: string; seconds: number | null }>; charged?: number; remix: string } | null>(null);
  const [designing, setDesigning] = useState(false);
  const [showAllLanguages, setShowAllLanguages] = useState(false);
  const [saveFor, setSaveFor] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);
  const [library, setLibrary] = useState<LibraryFile[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Audition: the idea tiles' samples, and the voice preview playing now. */
  const [samples, setSamples] = useState<Record<string, string>>({});
  const previewPlayer = useRef<HTMLAudioElement | null>(null);
  const [playingVoice, setPlayingVoice] = useState<string | null>(null);
  const accentStyle = { backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] };
  const set = (patch: Partial<SoundForm>) => setForm((f) => ({ ...f, ...patch }));
  const intro = ROOM_INTRO[room];
  const workspace = workspaceFor(room) as Exclude<SoundWorkspace, 'library'>;
  const toolOn = activeTool(room, form);
  const musicRoom = room === 'song' || room === 'music';
  const elevenMusic = musicRoom && form.engine === 'elevenlabs';
  const pickTool = (key: SoundToolKey) => {
    if (key === 'song' || key === 'music') onRoom?.(key);
    else if (key === 'say' || key === 'change' || key === 'design') set({ voiceMode: key });
    else if (key === 'dialogue') setForm((f) => ({ ...f, voiceMode: 'dialogue', lines: f.lines.length ? f.lines : defaultLines(voices ?? []) }));
    else if (key.startsWith('video-')) set({ videoKind: key.slice(6) as SoundForm['videoKind'] });
    else {
      // Audio Lab: Split a song and Time lyrics take sounds, so a picked video is let go.
      const labTool = key as LabTool;
      setForm((f) => {
        const picked = library?.find((i) => i.filename === f.source);
        const dropVideo = (labTool === 'split' || labTool === 'align') && picked?.mediaType === 'video';
        return { ...f, labTool, ...(dropVideo ? { source: '', recordingSeconds: null } : {}) };
      });
    }
  };

  // Reuse setup fills everything; Use prompt fills the words only.
  const appliedNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!start || appliedNonce.current === start.nonce) return;
    appliedNonce.current = start.nonce;
    const s = start.setup;
    setForm((f) => start.promptOnly
      ? { ...f, prompt: s.prompt ?? '', lyrics: s.lyrics ?? f.lyrics }
      : {
          ...EMPTY_FORM,
          prompt: s.prompt ?? '',
          lyrics: s.lyrics ?? '',
          sfxPrompt: s.sfxPrompt ?? '',
          duration: s.duration ?? null,
          variants: s.variants ?? 1,
          engine: s.engine ?? 'openart',
          videoKind: s.videoKind ?? 'sound',
          languages: s.languages ?? [],
          lipsync: s.lipsync !== false,
          timing: (s.segments ?? []).map((g) => ({ time: formatTime(s.videoKind === 'music' ? g.start : g.end ?? g.start), prompt: g.prompt, label: g.label ?? '' })),
          sourceVideo: s.sourceVideo ?? '',
          voiceMode: s.room === 'change' ? 'change' : s.room === 'dialogue' ? 'dialogue' : 'say',
          lines: s.lines ?? [],
          voice: s.voice ?? '',
          format: s.format ?? EXTRA_DEFAULTS.format,
          loop: s.loop ?? EXTRA_DEFAULTS.loop,
          influence: s.influence ?? EXTRA_DEFAULTS.influence,
          changeMode: s.changeMode ?? EXTRA_DEFAULTS.changeMode,
          pitch: s.pitch ?? EXTRA_DEFAULTS.pitch,
          denoise: s.denoise ?? EXTRA_DEFAULTS.denoise,
          keepSpeech: s.keepSpeech ?? EXTRA_DEFAULTS.keepSpeech,
          plan: s.plan ?? null,
          labTool: s.room && (LAB_TOOLS as string[]).includes(s.room) ? s.room as LabTool : 'clean',
          source: s.source ?? '',
          stems: s.stems === 6 ? 6 : 2,
        });
  }, [start]);

  useEffect(() => { setNote(''); setError(''); setSheet(null); }, [room]);
  useEffect(() => {
    apiFetch('/api/studio/sound/audition')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { samples?: Record<string, string> } | null) => { if (d?.samples) setSamples(d.samples); })
      .catch(() => {});
    return () => { previewPlayer.current?.pause(); };
  }, []);
  const playPreview = (v: StudioVoice) => {
    if (playingVoice === v.id) { previewPlayer.current?.pause(); setPlayingVoice(null); return; }
    previewPlayer.current?.pause();
    if (!v.preview) return;
    const a = new Audio(v.preview);
    a.onended = () => setPlayingVoice(null);
    previewPlayer.current = a;
    setPlayingVoice(v.id);
    void a.play().catch(() => setPlayingVoice(null));
  };

  const loadVoices = () => apiFetch('/api/studio/sound/voices')
    .then((r) => (r.ok ? r.json() : { voices: [] }))
    .then((d: { voices?: StudioVoice[]; studioVoices?: Array<{ id: string; name: string; description?: string; preview?: string | null }>; hidden?: string[]; studioError?: string | null }) => {
      setVoices(d.voices ?? []);
      setStudioVoices((d.studioVoices ?? []).map((v) => ({ ...v, ready: true, studio: true })));
      setHiddenVoices(d.hidden ?? []);
      setStudioError(d.studioError ? 'Could not read your Studio voices from ElevenLabs just now.' : '');
    })
    .catch(() => setVoices([]));

  useEffect(() => {
    if (room !== 'voices' || voices) return;
    void loadVoices();
  }, [room, voices]); // eslint-disable-line react-hooks/exhaustive-deps

  const setHidden = async (id: string, hide: boolean) => {
    const next = toggleHidden(hiddenVoices, id, hide);
    setHiddenVoices(next);
    try {
      const r = await apiFetch('/api/studio/sound/voices/hidden', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: next }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(d.hidden)) setHiddenVoices(d.hidden);
    } catch { /* the list shows what she chose; it saves next time */ }
  };

  const pickVoice = (id: string) => {
    if (voiceFor !== null) {
      const at = voiceFor;
      setForm((f) => ({ ...f, lines: f.lines.map((l, i) => (i === at ? { ...l, voice: id } : l)) }));
    } else {
      set({ voice: id });
      setPreviews(null);
    }
    setVoiceFor(null);
    setSheet(null);
  };

  const makePreviews = async () => {
    setDesigning(true);
    setError('');
    setNote('');
    setPreviews(null);
    setSaveFor(null);
    const remix = form.designMode === 'remix' ? form.voice : '';
    try {
      const r = await apiFetch('/api/studio/sound/voices/design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: form.prompt, ...(remix ? { remix } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !Array.isArray(d.previews)) throw new Error(typeof d.error === 'string' ? d.error : 'Could not make the previews.');
      setPreviews({ list: d.previews, charged: typeof d.charged === 'number' ? d.charged : undefined, remix });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the previews.');
    } finally {
      setDesigning(false);
    }
  };

  const saveVoice = async (generatedId: string) => {
    const name = saveName.trim();
    if (!name || !previews) return;
    setSaving(true);
    setError('');
    try {
      const r = await apiFetch('/api/studio/sound/voices/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: form.prompt, generatedId, ...(previews.remix ? { remix: previews.remix } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.voice) throw new Error(typeof d.error === 'string' ? d.error : 'Could not save the voice.');
      setNote(`Saved ${d.voice.name} to your Studio voices. Say it, Change it and Dialogue can use it now.`);
      setSaveFor(null);
      setSaveName('');
      setPreviews(null);
      void loadVoices();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the voice.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (room !== 'video' && room !== 'lab') return;
    let alive = true;
    apiFetch('/api/studio/gallery')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: Array<{ filename: string; url: string; mediaType: string; prompt: string | null; sound?: { part?: string } | null }> }) => {
        if (alive) {
          setLibrary((d.items ?? [])
            .filter((i) => (i.mediaType === 'video' || i.mediaType === 'audio') && i.sound?.part !== 'track')
            .map((i) => ({ filename: i.filename, url: i.url, prompt: i.prompt, mediaType: i.mediaType as LibraryFile['mediaType'] })));
        }
      })
      .catch(() => { if (alive) setLibrary([]); });
    return () => { alive = false; };
  }, [room]);
  const videos = useMemo(() => library?.filter((i) => i.mediaType === 'video') ?? null, [library]);

  useEffect(() => () => { if (recordingUrl) URL.revokeObjectURL(recordingUrl); }, [recordingUrl]);

  const setup = useMemo(() => buildSoundSetup(room, form), [room, form]);

  // The price, live: OpenArt's own check (free), or the ElevenLabs estimate.
  useEffect(() => {
    setPrice(null);
    setPriceError('');
    if (!setup) return;
    let alive = true;
    setPricing(true);
    const t = window.setTimeout(() => {
      apiFetch('/api/studio/sound/price', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setup, seconds: form.recordingSeconds }),
      })
        .then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!alive) return;
          if (!r.ok) setPriceError(typeof d.error === 'string' ? d.error : 'Could not read the price.');
          else setPrice(d as SoundPrice);
        })
        .catch(() => { if (alive) setPriceError('Could not read the price.'); })
        .finally(() => { if (alive) setPricing(false); });
    }, 600);
    return () => { alive = false; window.clearTimeout(t); setPricing(false); };
  }, [setup, form.recordingSeconds]);

  const previewPlan = async () => {
    const words = form.prompt.trim();
    if (!words) return;
    setPlanning(true);
    setError('');
    try {
      const r = await apiFetch('/api/studio/sound/music-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setup: { room, engine: 'elevenlabs', prompt: words, ...(form.duration !== null ? { duration: form.duration } : {}) } }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.plan) throw new Error(typeof d.error === 'string' ? d.error : 'Could not get the preview.');
      set({ plan: d.plan as MusicPlan });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not get the preview.');
    } finally {
      setPlanning(false);
    }
  };

  const make = async () => {
    if (!setup) return;
    setRunning(true);
    setError('');
    setNote('');
    try {
      const r = await apiFetch('/api/studio/sound/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setup }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.jobId !== 'string') throw new Error(typeof d.error === 'string' ? d.error : 'Could not start it.');
      onStarted?.(d.jobId);
      setNote('Started. It plays here when it\'s ready.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start it.');
    } finally {
      setRunning(false);
    }
  };

  const enhance = async () => {
    const words = form.prompt.trim();
    if (!words || enhancing || room === 'voices') return;
    setEnhancing(true);
    setError('');
    try {
      const r = await apiFetch('/api/studio/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: words, soundRoom: room }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.enhanced !== 'string') throw new Error(typeof d.error === 'string' ? d.error : 'The wand could not help just now.');
      set({ prompt: d.enhanced.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The wand could not help just now.');
    } finally {
      setEnhancing(false);
    }
  };

  const uploadRecording = async (file: File) => {
    setUploading(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      const r = await apiFetch('/api/studio/sound/recording', { method: 'POST', body });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.token !== 'string') throw new Error(typeof d.error === 'string' ? d.error : 'Upload failed.');
      if (recordingUrl) URL.revokeObjectURL(recordingUrl);
      setRecordingUrl(URL.createObjectURL(file));
      set({ recording: d.token, recordingName: file.name, recordingSeconds: null, source: '' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const ring = { '--tw-ring-color': colors.accent } as CSSProperties;
  const readSeconds = (d: number) => { if (Number.isFinite(d) && d > 0) set({ recordingSeconds: Math.round(d * 10) / 10 }); };
  const changing = room === 'voices' && form.voiceMode === 'change';
  const lab = room === 'lab';
  const soundsOnly = lab && (form.labTool === 'split' || form.labTool === 'align');
  const dubbing = room === 'video' && form.videoKind === 'dub';
  const timingKind = room === 'video' && form.videoKind !== 'dub' ? form.videoKind : null;
  const timing = timingKind ? timingSegments(form.timing, timingKind) : {};
  const starters = room === 'voices' || room === 'lab' || dubbing ? [] : STARTERS[room];
  const lengthTool = room === 'effects' ? (form.engine === 'openart' ? 'text-to-sfx' : 'eleven-sfx') : elevenMusic ? (form.plan ? null : 'eleven-music') : room === 'song' ? 'text-to-song' : room === 'music' ? 'text-to-music' : null;
  const len = lengthTool ? LENGTHS[lengthTool] : null;
  const lengthValue = form.duration ?? len?.fallback ?? 0;
  const autoLength = room === 'effects' && form.engine === 'elevenlabs' && form.duration === null;
  const hasTakes = (musicRoom && !elevenMusic) || (room === 'video' && !dubbing) || (room === 'effects' && form.engine === 'openart');
  const hasFormat = (room === 'music' && !elevenMusic) || (room === 'video' && !dubbing) || (room === 'effects' && form.engine === 'openart');
  const hasSettings = !!len || hasTakes || room === 'effects' || changing || (lab && form.labTool === 'split');
  const allVoices = [...(voices ?? []), ...studioVoices];
  const voiceName = (id: string) => allVoices.find((v) => v.id === id)?.name ?? (id.startsWith('studio:') ? 'Studio voice' : id ? id.charAt(0).toUpperCase() + id.slice(1) : 'Pick a voice');
  const pickedVoice = allVoices.find((v) => v.id === form.voice);
  const groups = voiceGroups(voices ?? [], studioVoices, hiddenVoices);
  const designingVoice = room === 'voices' && form.voiceMode === 'design';
  const dialogue = room === 'voices' && form.voiceMode === 'dialogue';
  const remixing = designingVoice && form.designMode === 'remix';
  const designReady = remixing ? !!form.voice && form.prompt.trim().length >= 5 : form.prompt.trim().length >= 20;
  const chars = dialogueChars(form.lines);
  const pickedVideo = videos?.find((v) => v.filename === form.sourceVideo);
  const pickedSource = library?.find((v) => v.filename === form.source);
  const labFiles = library?.filter((i) => !soundsOnly || i.mediaType === 'audio') ?? null;
  const settingsParts = settingsChips(room, form, len ? (autoLength ? 'Auto length' : formatLength(lengthValue)) : null, hasTakes);
  const needs = NEEDS[room === 'voices' ? (remixing ? 'remix' : form.voiceMode) : lab ? form.labTool : dubbing ? 'dub' : room];
  const kind = setup && !pricing ? priceKind(price) : null;
  const cost = !setup ? 'Price shows here'
    : pricing ? 'Pricing…'
      : price ? pricePill(price)
        : priceError ? 'No price yet' : 'Price shows here';

  /** A small icon button in the composer's tool row. Label shows when it's on. */
  const tool = (key: string, icon: ReactNode, label: string, onClick: () => void, opts: { on?: boolean; busy?: boolean; disabled?: boolean; dot?: boolean; showLabel?: boolean } = {}) => (
    <button key={key} type="button" onClick={onClick} disabled={opts.disabled} title={label} aria-label={label}
      className={cn('relative flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium transition-colors disabled:opacity-40',
        opts.on ? '' : cn(colors.textMuted, 'hover:bg-black/10 dark:hover:bg-white/10'))}
      style={opts.on ? { background: colors.accent, color: 'var(--bytelight-on-accent)' } : undefined}>
      {opts.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {(opts.on || opts.showLabel) ? <span>{label}</span> : <span className="sr-only">{label}</span>}
      {opts.dot && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full" style={{ background: colors.accent }} />}
    </button>
  );

  const chosen = (id: string) => (voiceFor !== null ? form.lines[voiceFor]?.voice === id : form.voice === id);
  /** One voice in the sheet. Studio voices carry Hide (or Show, once hidden): it
   *  only changes Studio's list, never her ElevenLabs account. */
  const voiceRow = (v: StudioVoice, action?: 'hide' | 'show') => (
    <div key={v.id} className={cn('flex items-center gap-2 rounded-2xl border p-2', chosen(v.id) ? '' : colors.panelBorder)}
      style={chosen(v.id) ? { borderColor: colors.accent } : undefined}>
      <button type="button" disabled={!v.ready || action === 'show'} onClick={() => pickVoice(v.id)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
          {v.studio ? <Sparkles className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm font-semibold', colors.textMain)}>{v.name}</span>
          <span className={cn('block truncate text-[11px]', colors.textMuted)}>
            {v.studio ? (v.description || 'Studio voice') : v.ready ? 'Ready' : 'Set up voice: no ElevenLabs voice ID for the chat yet'}
          </span>
        </span>
      </button>
      {v.preview && action !== 'show' && (
        <button type="button" onClick={() => playPreview(v)}
          aria-label={playingVoice === v.id ? `Stop ${v.name}'s preview` : `Hear ${v.name}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
          style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
          {playingVoice === v.id ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
      )}
      {action && (
        <button type="button" onClick={() => void setHidden(v.id, action === 'hide')}
          aria-label={action === 'hide' ? `Hide ${v.name} from Studio` : `Show ${v.name} in Studio again`}
          className={cn('flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium', colors.textMuted)}>
          {action === 'hide' ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} {action === 'hide' ? 'Hide' : 'Show'}
        </button>
      )}
    </div>
  );

  return (
    <div className="bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4">
      {topSlot}
      <div className="space-y-4">
        {/* The workspace's tools */}
        <div className="space-y-1.5 px-1">
          <SoundToolPills colors={colors} tools={WORKSPACE_TOOLS[workspace]} active={toolOn} onPick={pickTool}
            after={(key) => (
              <InfoButton colors={colors} label={WORKSPACE_TOOLS[workspace].find((t) => t.key === key)?.label ?? 'this tool'}
                onClick={() => { setInfoFor(infoKeyFor(key, form.engine)); setSheet('info'); }} />
            )} />
          {room === 'video' && <p className={cn('text-[11px]', colors.textMuted)}>{VIDEO_KIND_LINE[form.videoKind]}</p>}
          {(room === 'effects' || musicRoom) && (
            <ProviderCards colors={colors} job={musicRoom ? 'music' : 'effects'} engine={form.engine}
              onPick={(engine) => set({ engine, duration: null, plan: null })} onCompare={() => setSheet('compare')} />
          )}
        </div>

        {/* The composer card */}
        <section className={cn('overflow-hidden rounded-3xl border shadow-lg backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
          <StarterRail colors={colors} ideas={starters} picked={form.prompt} onPick={(idea) => set({ prompt: idea })} samples={tileSamples(room, starters, samples)} />

          {/* Tool row: what's folded away, one tap each */}
          <div className="flex flex-wrap items-center gap-1 px-2 pt-2">
            {room === 'voices' && !dialogue && (!designingVoice || remixing) && tool('voice', <UserRound className="h-4 w-4" />, pickedVoice ? (remixing ? `Remix ${pickedVoice.name}` : pickedVoice.name) : (remixing ? 'Pick a voice to remix' : 'Pick a voice'), () => { setVoiceFor(null); setSheet('voice'); }, { dot: !form.voice, showLabel: true })}
            {room === 'video' && tool('video', <Clapperboard className="h-4 w-4" />, pickedVideo ? 'Change video' : 'Pick a video', () => setSheet('video'), { dot: !form.sourceVideo, showLabel: true })}
            {room === 'song' && !elevenMusic && tool('lyrics', <FileText className="h-4 w-4" />, form.lyrics.trim() ? 'Your lyrics' : 'Lyrics', () => setSheet('lyrics'), { dot: !!form.lyrics.trim(), showLabel: true })}
            {elevenMusic && tool('plan', <ListMusic className="h-4 w-4" />, form.plan ? 'Preview again' : 'Preview sections (free)', () => void previewPlan(), { busy: planning, disabled: !form.prompt.trim(), showLabel: true })}
            {lab && tool('source', <FolderOpen className="h-4 w-4" />, pickedSource ? 'Change file' : 'Pick from Library', () => setSheet('source'), { dot: !form.source && !form.recording, showLabel: true })}
            {lab && tool('upload', <Upload className="h-4 w-4" />, form.recording ? 'Upload another' : 'Upload', () => fileRef.current?.click(), { busy: uploading, showLabel: true })}
            {timingKind && tool('timing', <Clock className="h-4 w-4" />, timing.segments?.length ? `Timing (${timing.segments.length})` : 'Timing', () => setSheet('timing'), { dot: !!timing.error, showLabel: true })}
            {room !== 'voices' && !lab && !dubbing && tool('wand', <Wand2 className="h-4 w-4" />, 'Improve the prompt', () => void enhance(), { busy: enhancing, disabled: !form.prompt.trim() })}
          </div>

          {/* The words, or the recording */}
          <div className="px-3 pb-2 pt-1">
            {dialogue ? (
              <div className="space-y-2 py-2">
                {form.lines.map((line, i) => (
                  <div key={i} className={cn('space-y-1.5 rounded-2xl border p-2', colors.panelBorder)}>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => { setVoiceFor(i); setSheet('voice'); }}
                        className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', colors.textMain)}
                        style={{ background: `color-mix(in srgb, ${colors.accent} 16%, transparent)` }}>
                        <UserRound className="h-3.5 w-3.5" /> {voiceName(line.voice)}
                      </button>
                      <span className="flex-1" />
                      {form.lines.length > 1 && (
                        <button type="button" aria-label={`Remove line ${i + 1}`} className={cn('rounded-full p-1', colors.textMuted)}
                          onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}>
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <textarea value={line.text} rows={2} placeholder="Their line. Tags like [laughs] work here."
                      onChange={(e) => { const text = e.target.value; setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, text } : l)) })); }}
                      className={cn('w-full resize-none bg-transparent px-1 text-sm leading-relaxed placeholder:opacity-50 focus:outline-none', colors.textMain)} />
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  <button type="button" disabled={form.lines.length >= 60}
                    onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { voice: f.lines.length >= 2 ? f.lines[f.lines.length - 2].voice : (voices?.[0]?.id ?? ''), text: '' }] }))}
                    className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-40', colors.panelBorder, colors.textMain)}>
                    <Plus className="h-3.5 w-3.5" /> Add line
                  </button>
                  <span className="flex-1" />
                  <span className={cn('text-[11px]', chars > DIALOGUE_MAX_CHARS ? 'font-semibold' : '', colors.textMuted)}
                    style={chars > DIALOGUE_MAX_CHARS ? { color: colors.accent } : undefined}>
                    {chars.toLocaleString()} / {DIALOGUE_MAX_CHARS.toLocaleString()}
                  </span>
                </div>
              </div>
            ) : designingVoice ? (
              <div className="space-y-2 py-2">
                <SegmentedControl options={[{ value: 'new', label: 'New voice' }, { value: 'remix', label: 'Remix a voice' }]}
                  value={form.designMode} onChange={(designMode) => { set({ designMode }); setPreviews(null); }} colors={colors} />
                <textarea value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} rows={4}
                  placeholder={PLACEHOLDERS[remixing ? 'remix' : 'design']}
                  className={cn('w-full resize-none bg-transparent px-1 py-1 text-[15px] leading-relaxed placeholder:opacity-50 focus:outline-none', colors.textMain)}
                  style={ring} />
                <p className={cn('text-right text-[11px]', colors.textMuted)}>{form.prompt.length} / 1000</p>
                {previews && (
                  <div className="space-y-2">
                    {previews.list.map((p, i) => (
                      <div key={p.id} className={cn('space-y-1.5 rounded-2xl border p-2', colors.panelBorder)}>
                        <div className="flex items-center gap-2">
                          <span className={cn('text-xs font-semibold', colors.textMain)}>Preview {i + 1}</span>
                          <span className="flex-1" />
                          {saveFor !== p.id && (
                            <button type="button" onClick={() => { setSaveFor(p.id); setSaveName(''); }}
                              className="rounded-full px-3 py-1 text-xs font-semibold" style={accentStyle}>Save</button>
                          )}
                        </div>
                        <audio src={p.audio} controls className="h-9 w-full" />
                        {saveFor === p.id && (
                          <div className="flex items-center gap-2">
                            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Name this voice" maxLength={60} autoFocus
                              className={cn('min-w-0 flex-1 rounded-lg border bg-transparent px-2 py-1.5 text-sm focus:outline-none focus:ring-2', colors.panelBorder, colors.textMain)} style={ring} />
                            <button type="button" disabled={!saveName.trim() || saving} onClick={() => void saveVoice(p.id)}
                              className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={accentStyle}>
                              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Keep it
                            </button>
                            <button type="button" onClick={() => setSaveFor(null)} aria-label="Cancel saving" className={cn('rounded-full p-1', colors.textMuted)}><X className="h-3.5 w-3.5" /></button>
                          </div>
                        )}
                      </div>
                    ))}
                    <p className={cn('text-[11px]', colors.textMuted)}>
                      Playing these is free.{typeof previews.charged === 'number' ? ` Making them cost ${previews.charged.toLocaleString()} credits.` : ''} Saving one adds it to your Studio voices.
                    </p>
                  </div>
                )}
              </div>
            ) : lab ? (
              <div className="space-y-2 py-2">
                <input ref={fileRef} type="file" accept={soundsOnly ? 'audio/*' : 'audio/*,video/mp4,video/quicktime'} className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadRecording(f); }} />
                {pickedSource ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className={cn('min-w-0 flex-1 truncate text-xs', colors.textMain)}>{pickedSource.prompt ?? pickedSource.filename}</span>
                      <button type="button" onClick={() => set({ source: '', recordingSeconds: null })} className={cn('rounded-full p-1', colors.textMuted)} aria-label="Clear the file"><X className="h-3.5 w-3.5" /></button>
                    </div>
                    {pickedSource.mediaType === 'video'
                      ? <video key={pickedSource.filename} src={pickedSource.url} className="max-h-48 w-full rounded-xl" controls playsInline preload="metadata" onLoadedMetadata={(e) => readSeconds(e.currentTarget.duration)} />
                      : <audio key={pickedSource.filename} src={pickedSource.url} className="w-full" controls preload="metadata" onLoadedMetadata={(e) => readSeconds(e.currentTarget.duration)} />}
                  </div>
                ) : form.recording && recordingUrl ? (
                  <div className="space-y-1.5">
                    <p className={cn('truncate text-xs', colors.textMain)}>{form.recordingName}</p>
                    <audio src={recordingUrl} controls className="w-full" onLoadedMetadata={(e) => readSeconds(e.currentTarget.duration)} />
                  </div>
                ) : (
                  <button type="button" onClick={() => setSheet('source')}
                    className={cn('flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed py-6 text-sm', colors.panelBorder, colors.textMuted)}>
                    <FolderOpen className="h-5 w-5" style={{ color: colors.accent }} />
                    {soundsOnly ? 'Pick a sound from Library, or upload one' : 'Pick a sound or video from Library, or upload one'}
                  </button>
                )}
                {form.labTool === 'align' ? (
                  <textarea value={form.lyrics} onChange={(e) => set({ lyrics: e.target.value })} rows={6}
                    placeholder={PLACEHOLDERS.align}
                    className={cn('w-full resize-none rounded-xl border bg-transparent px-3 py-2 text-[15px] leading-relaxed placeholder:opacity-50 focus:outline-none focus:ring-2', colors.panelBorder, colors.textMain)}
                    style={ring} />
                ) : (
                  <p className={cn('text-[11px]', colors.textMuted)}>{LAB_LINE[form.labTool]}</p>
                )}
              </div>
            ) : changing ? (
              <div className="space-y-2 py-2">
                <input ref={fileRef} type="file" accept="audio/*,video/mp4,video/webm" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadRecording(f); }} />
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                  className={cn('flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed py-6 text-sm', colors.panelBorder, colors.textMuted)}>
                  {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" style={{ color: colors.accent }} />}
                  {form.recording ? 'Use a different recording' : 'Upload a recording'}
                </button>
                {recordingUrl && (
                  <>
                    <p className={cn('truncate text-xs', colors.textMuted)}>{form.recordingName}</p>
                    <audio src={recordingUrl} controls className="w-full"
                      onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) set({ recordingSeconds: Math.round(d * 10) / 10 }); }} />
                  </>
                )}
              </div>
            ) : (
              <>
                {room === 'video' && pickedVideo && (
                  <div className="mb-2 flex items-center gap-2">
                    <span className="block h-12 w-10 shrink-0 rounded-lg"><VideoThumb key={pickedVideo.url} src={pickedVideo.url} colors={colors} className="h-full w-full object-cover" iconClassName="h-4 w-4" /></span>
                    <span className={cn('min-w-0 flex-1 truncate text-xs', colors.textMuted)}>{pickedVideo.prompt ?? pickedVideo.filename}</span>
                    <button type="button" onClick={() => set({ sourceVideo: '' })} className={cn('rounded-full p-1', colors.textMuted)} aria-label="Clear the video"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                {dubbing ? (
                  <div className="space-y-3 py-1">
                    <div>
                      <p className={cn('mb-1.5 text-[11px] font-semibold uppercase tracking-wide', colors.textMuted)}>Dub into</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(showAllLanguages ? DUB_LANGUAGES : DUB_LANGUAGES.slice(0, DUB_TOP)).map((l) => {
                          const on = form.languages.includes(l.code);
                          return (
                            <button key={l.code} type="button" aria-pressed={on}
                              onClick={() => set({ languages: on ? form.languages.filter((c) => c !== l.code) : [...form.languages, l.code] })}
                              className={cn('rounded-full border px-3 py-1.5 text-xs font-medium', on ? '' : cn(colors.panelBorder, colors.textMain))}
                              style={on ? { background: colors.accent, borderColor: colors.accent, color: 'var(--bytelight-on-accent)' } : undefined}>
                              {l.name}
                            </button>
                          );
                        })}
                        <button type="button" onClick={() => setShowAllLanguages((o) => !o)} className={cn('rounded-full px-3 py-1.5 text-xs underline', colors.textMuted)}>
                          {showAllLanguages ? 'Fewer languages' : `All ${DUB_LANGUAGES.length} languages`}
                        </button>
                      </div>
                    </div>
                    <div>
                      <p className={cn('mb-1.5 text-[11px] font-semibold uppercase tracking-wide', colors.textMuted)}>Lip sync</p>
                      <SegmentedControl options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]}
                        value={form.lipsync ? 'on' : 'off'} onChange={(v) => set({ lipsync: v === 'on' })} colors={colors} />
                    </div>
                    <p className={cn('text-[11px]', colors.textMuted)}>Captions and on-screen text stay as they are. Each language comes back as its own video, beside the original.</p>
                  </div>
                ) : (
                <textarea value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} rows={5}
                  placeholder={PLACEHOLDERS[room === 'voices' ? 'say' : room]}
                  className={cn('w-full resize-none bg-transparent px-1 py-1 text-[15px] leading-relaxed placeholder:opacity-50 focus:outline-none', colors.textMain)}
                  style={ring} />
                )}
                {room === 'voices' && <p className={cn('text-right text-[11px]', colors.textMuted)}>{form.prompt.length} / 5000</p>}
                {elevenMusic && form.plan && (
                  <MusicPlanEditor colors={colors} plan={form.plan} withLines={room === 'song'}
                    onChange={(plan) => set({ plan })} onClear={() => set({ plan: null })} />
                )}
              </>
            )}
          </div>

          {/* The cost and the settings in full, then Settings and Make */}
          <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2 pt-1">
            <span className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', kind === 'estimate' ? 'border-dashed' : '', kind ? '' : colors.panelBorder, colors.textMain)}
              style={kind ? { borderColor: `color-mix(in srgb, ${colors.accent} ${kind === 'quote' ? 70 : 45}%, transparent)` } : undefined}>
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: colors.accent }} />
              {cost}
              {kind && (
                <span className="rounded-full px-1.5 py-px text-[9px] font-bold uppercase tracking-wide"
                  style={kind === 'quote'
                    ? { background: colors.accent, color: 'var(--bytelight-on-accent)' }
                    : { background: `color-mix(in srgb, ${colors.accent} 16%, transparent)` }}>
                  {kind === 'quote' ? 'Quote' : 'Estimate'}
                </span>
              )}
            </span>
            {settingsParts.map((part) => (
              <button key={part} type="button" onClick={() => setSheet('settings')}
                className={cn('rounded-full px-2.5 py-1 text-xs font-medium', colors.textMain)}
                style={{ background: `color-mix(in srgb, ${colors.accent} 14%, transparent)` }}>
                {part}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 px-3 pb-3">
            {hasSettings && (
              <button type="button" onClick={() => setSheet('settings')}
                className={cn('flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-medium', colors.panelBorder, colors.textMain)}>
                <Settings2 className="h-4 w-4" /> Settings
              </button>
            )}
            {designingVoice ? (
              <button type="button" onClick={() => void makePreviews()} disabled={!designReady || designing}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                style={accentStyle}>
                {designing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {previews ? 'Make 3 new previews' : 'Make 3 previews'}
              </button>
            ) : (
              <button type="button" onClick={() => void make()} disabled={!setup || running || (dialogue && chars > DIALOGUE_MAX_CHARS) || (price?.engine === 'openart' && price.affordable === false)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                style={accentStyle}>
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music2 className="h-4 w-4" />}
                Make
              </button>
            )}
          </div>
        </section>

        <p className={cn('-mt-2 px-1 text-[11px]', colors.textMuted)}>
          {designingVoice
            ? (designReady ? 'ElevenLabs charges for making the previews and gives no price first. Playing them is free.' : needs)
            : timing.error ? `Timing: ${timing.error}` : !setup ? needs : priceError ? priceError : price ? priceLine(price) : ''}
        </p>
        {note && <p className={cn('px-1 text-xs', colors.textMain)}>{note}</p>}
        {error && <p className={cn('px-1 text-sm font-semibold', colors.textMain)}>{error}</p>}

        {afterCard}
      </div>

      <AnimatePresence>
        {sheet === 'info' && infoFor && <SoundInfoSheet key="info" colors={colors} which={infoFor} onClose={() => setSheet(null)} />}
        {sheet === 'compare' && (
          <CompareSheet key="compare" colors={colors} onClose={() => setSheet(null)}
            pair={musicRoom ? [room as 'song' | 'music', `${room as 'song' | 'music'}-elevenlabs`] : ['effects-openart', 'effects-elevenlabs']} />
        )}

        {sheet === 'settings' && (
          <SoundSheet colors={colors} title="Settings" hint={`${intro.title}: the price updates as you change these.`} onClose={() => setSheet(null)}>
            {room === 'video' && form.videoKind === 'sound' && (
              <SheetRow colors={colors} label="Effects words (optional)">
                <textarea value={form.sfxPrompt} onChange={(e) => set({ sfxPrompt: e.target.value })} rows={2}
                  placeholder="a can opening, then pouring"
                  className={cn('w-full resize-none rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2', colors.panelBg, colors.panelBorder, colors.textMain)} style={ring} />
              </SheetRow>
            )}
            {len && (
              <SheetRow colors={colors} label="Length" value={autoLength ? 'Auto' : formatLength(lengthValue)}>
                <input type="range" min={len.min} max={len.max} step={len.step} value={lengthValue}
                  onChange={(e) => set({ duration: Number(e.target.value) })} className="w-full" style={{ accentColor: colors.accent }} />
                {room === 'effects' && form.engine === 'elevenlabs' && form.duration !== null && (
                  <button type="button" onClick={() => set({ duration: null })} className={cn('mt-1 text-[11px] underline', colors.textMuted)}>Let ElevenLabs pick</button>
                )}
              </SheetRow>
            )}
            {room === 'effects' && form.engine === 'elevenlabs' && (
              <>
                <SheetRow colors={colors} label="Loop">
                  <SegmentedControl options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'Seamless loop' }]}
                    value={form.loop ? 'on' : 'off'} onChange={(v) => set({ loop: v === 'on' })} colors={colors} />
                </SheetRow>
                <SheetRow colors={colors} label="Follow my words" value={form.influence.toFixed(1)}>
                  <input type="range" min={0} max={1} step={0.1} value={form.influence}
                    onChange={(e) => set({ influence: Number(e.target.value) })} className="w-full" style={{ accentColor: colors.accent }} />
                  <p className={cn('mt-1 text-[11px]', colors.textMuted)}>Higher sticks closer to your words; lower lets ElevenLabs play. 0.3 is its default.</p>
                </SheetRow>
              </>
            )}
            {changing && (
              <>
                <SheetRow colors={colors} label="Mode">
                  <SegmentedControl options={[{ value: 'speech', label: 'Speech' }, { value: 'singing', label: 'Singing' }]}
                    value={form.changeMode} onChange={(changeMode) => set({ changeMode })} colors={colors} />
                  <p className={cn('mt-2 text-[11px]', colors.textMuted)}>Singing keeps your melody.</p>
                </SheetRow>
                <SheetRow colors={colors} label="Pitch" value={`${form.pitch > 0 ? '+' : ''}${form.pitch} semitones`}>
                  <input type="range" min={-24} max={24} step={1} value={form.pitch}
                    onChange={(e) => set({ pitch: Number(e.target.value) })} className="w-full" style={{ accentColor: colors.accent }} />
                </SheetRow>
                <SheetRow colors={colors} label="Background noise">
                  <SegmentedControl options={[{ value: 'keep', label: 'Leave it' }, { value: 'remove', label: 'Remove it' }]}
                    value={form.denoise ? 'remove' : 'keep'} onChange={(v) => set({ denoise: v === 'remove' })} colors={colors} />
                </SheetRow>
              </>
            )}
            {room === 'video' && form.videoKind !== 'sfx' && !dubbing && (
              <SheetRow colors={colors} label="The video's own speech">
                <SegmentedControl options={[{ value: 'keep', label: 'Keep it' }, { value: 'drop', label: 'Drop it' }]}
                  value={form.keepSpeech ? 'keep' : 'drop'} onChange={(v) => set({ keepSpeech: v === 'keep' })} colors={colors} />
              </SheetRow>
            )}
            {lab && form.labTool === 'split' && (
              <SheetRow colors={colors} label="Parts">
                <SegmentedControl options={[{ value: '2', label: '2: vocals and backing' }, { value: '6', label: '6 parts' }]}
                  value={String(form.stems)} onChange={(v) => set({ stems: v === '6' ? 6 : 2 })} colors={colors} />
                <p className={cn('mt-2 text-[11px]', colors.textMuted)}>Six splits the backing into drums, bass and more. Every part lands in the take's Tracks drawer.</p>
              </SheetRow>
            )}
            {hasFormat && (
              <SheetRow colors={colors} label="File type">
                <SegmentedControl options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }, { value: 'm4a', label: 'M4A' }]}
                  value={form.format} onChange={(format) => set({ format })} colors={colors} />
              </SheetRow>
            )}
            {hasTakes && (
              <SheetRow colors={colors} label="Takes" value={form.variants > 1 ? 'Each take is charged in full' : undefined}>
                <SegmentedControl options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]}
                  value={String(form.variants)} onChange={(v) => set({ variants: Number(v) })} colors={colors} />
              </SheetRow>
            )}
          </SoundSheet>
        )}

        {sheet === 'lyrics' && (
          <SoundSheet colors={colors} title="Lyrics" hint="Leave empty and the song writes its own words. Tags like [Verse] and [Chorus] help." onClose={() => setSheet(null)}>
            <textarea value={form.lyrics} onChange={(e) => set({ lyrics: e.target.value })} rows={12}
              placeholder={'[Verse]\n…\n\n[Chorus]\n…'}
              className={cn('w-full resize-none rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2', colors.panelBg, colors.panelBorder, colors.textMain)} style={ring} />
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => set({ lyrics: '' })} className={cn('flex-1 rounded-xl border py-2.5 text-sm', colors.panelBorder, colors.textMain)}>Clear</button>
              <button type="button" onClick={() => setSheet(null)} className="flex-1 rounded-xl py-2.5 text-sm font-semibold" style={accentStyle}>Done</button>
            </div>
          </SoundSheet>
        )}

        {sheet === 'voice' && (
          <SoundSheet colors={colors} title="Voice" hint="The chat's voices, then the Studio voices you designed." onClose={() => { setVoiceFor(null); setSheet(null); }}>
            {voices === null ? <p className={cn('text-xs', colors.textMuted)}>Loading voices…</p> : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  {groups.chat.map((v) => voiceRow(v))}
                </div>
                {(groups.studio.length > 0 || studioError) && (
                  <div className="space-y-1.5">
                    <p className={cn('px-1 text-[11px] font-semibold uppercase tracking-wide', colors.textMuted)}>Studio voices</p>
                    {studioError && <p className={cn('px-1 text-[11px]', colors.textMuted)}>{studioError}</p>}
                    {groups.studio.map((v) => voiceRow(v, 'hide'))}
                  </div>
                )}
                {groups.hidden.length > 0 && (
                  <div className="space-y-1.5">
                    <button type="button" onClick={() => setShowHidden((o) => !o)} className={cn('px-1 text-[11px] font-semibold uppercase tracking-wide', colors.textMuted)}>
                      {showHidden ? 'Hide the hidden voices' : `Hidden (${groups.hidden.length})`}
                    </button>
                    {showHidden && (
                      <>
                        <p className={cn('px-1 text-[11px]', colors.textMuted)}>Hidden only from Studio's list. They're still in your ElevenLabs account.</p>
                        {groups.hidden.map((v) => voiceRow(v, 'show'))}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </SoundSheet>
        )}

        {sheet === 'timing' && timingKind && (
          <SoundSheet colors={colors} title="Timing"
            hint={timingKind === 'music'
              ? 'Each row changes the music from its time. The first starts at 0:00; space the rest 5 seconds apart or more.'
              : 'Each row places effects until its time, starting where the row above ends.'}
            onClose={() => setSheet(null)}>
            {timingKind === 'sound' && (
              <p className={cn('mb-3 text-[11px]', colors.textMuted)}>In Music + effects these rows place the effects only; the music can't change at set moments here. For music that changes, use the Music pill.</p>
            )}
            <div className="space-y-2">
              {form.timing.map((row, i) => {
                const editRow = (patch: Partial<TimingRow>) => setForm((f) => ({ ...f, timing: f.timing.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
                return (
                  <div key={i} className={cn('space-y-1.5 rounded-2xl border p-2', colors.panelBorder)}>
                    <div className="flex items-center gap-2">
                      <span className={cn('text-xs', colors.textMuted)}>{timingKind === 'music' ? 'From' : 'Until'}</span>
                      {timingKind === 'music' && i === 0
                        ? <span className={cn('text-xs font-semibold', colors.textMain)}>0:00</span>
                        : <input value={row.time} onChange={(e) => editRow({ time: e.target.value })} inputMode="decimal" placeholder="0:05" aria-label={`Row ${i + 1} time`}
                            className={cn('w-16 rounded-lg border bg-transparent px-2 py-1 text-xs focus:outline-none focus:ring-2', colors.panelBorder, colors.textMain)} style={ring} />}
                      {timingKind === 'music' && (
                        <select value={row.label} onChange={(e) => editRow({ label: e.target.value })} aria-label={`Row ${i + 1} section`}
                          className={cn('rounded-lg border bg-transparent px-1.5 py-1 text-xs', colors.panelBorder, colors.textMain)}>
                          <option value="">Section</option>
                          {['intro', 'verse', 'pre-chorus', 'chorus', 'bridge', 'break', 'silence', 'outro'].map((l) => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
                        </select>
                      )}
                      <span className="flex-1" />
                      <button type="button" aria-label={`Remove row ${i + 1}`} className={cn('rounded-full p-1', colors.textMuted)}
                        onClick={() => setForm((f) => ({ ...f, timing: f.timing.filter((_, j) => j !== i) }))}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input value={row.prompt} onChange={(e) => editRow({ prompt: e.target.value })} maxLength={200}
                      placeholder={timingKind === 'music' ? 'calm piano' : 'footsteps on gravel'} aria-label={`Row ${i + 1} words`}
                      className={cn('w-full rounded-lg border bg-transparent px-2 py-1.5 text-sm focus:outline-none focus:ring-2', colors.panelBorder, colors.textMain)} style={ring} />
                  </div>
                );
              })}
              <button type="button" disabled={form.timing.length >= 30}
                onClick={() => setForm((f) => ({ ...f, timing: [...f.timing, { time: '', prompt: '', label: '' }] }))}
                className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-40', colors.panelBorder, colors.textMain)}>
                <Plus className="h-3.5 w-3.5" /> Add a moment
              </button>
              {timing.error && <p className={cn('text-xs font-semibold', colors.textMain)}>{timing.error}</p>}
              {form.timing.length > 0 && (
                <button type="button" onClick={() => set({ timing: [] })} className={cn('text-[11px] underline', colors.textMuted)}>Clear the timing</button>
              )}
            </div>
          </SoundSheet>
        )}

        {sheet === 'source' && (
          <SoundSheet colors={colors} title="Pick from Library" hint={soundsOnly ? 'Your sounds, newest first.' : 'Your sounds and videos, newest first.'} onClose={() => setSheet(null)}>
            {labFiles === null ? (
              <p className={cn('text-xs', colors.textMuted)}>Loading Library…</p>
            ) : labFiles.length === 0 ? (
              <p className={cn('text-xs', colors.textMuted)}>Nothing here yet. Upload one instead.</p>
            ) : (
              <div className="space-y-1.5">
                {labFiles.map((f) => (
                  <button key={f.filename} type="button"
                    onClick={() => { set({ source: f.filename, recording: '', recordingName: '', recordingSeconds: null }); setSheet(null); }}
                    className={cn('flex w-full items-center gap-3 rounded-2xl border p-2 text-left', form.source === f.filename ? '' : colors.panelBorder)}
                    style={form.source === f.filename ? { borderColor: colors.accent } : undefined}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl" style={f.mediaType === 'audio' ? { background: colors.accent, color: 'var(--bytelight-on-accent)' } : undefined}>
                      {f.mediaType === 'video'
                        ? <VideoThumb src={f.url} colors={colors} className="h-full w-full object-cover" iconClassName="h-4 w-4" />
                        : <Music2 className="h-4 w-4" />}
                    </span>
                    <span className={cn('line-clamp-2 min-w-0 flex-1 text-xs', colors.textMain)}>{f.prompt ?? f.filename}</span>
                  </button>
                ))}
              </div>
            )}
          </SoundSheet>
        )}

        {sheet === 'video' && (
          <SoundSheet colors={colors} title="Pick a video" hint="Your Studio videos, newest first." onClose={() => setSheet(null)}>
            {videos === null ? (
              <p className={cn('text-xs', colors.textMuted)}>Loading your videos…</p>
            ) : videos.length === 0 ? (
              <p className={cn('text-xs', colors.textMuted)}>No Studio videos yet. Make one in Visual, then come back.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {videos.map((v) => (
                  <button key={v.filename} type="button" onClick={() => { set({ sourceVideo: v.filename }); setSheet(null); }}
                    className={cn('relative aspect-[3/4] overflow-hidden rounded-xl border-2', colors.panelBorder)}
                    style={form.sourceVideo === v.filename ? { borderColor: colors.accent } : undefined}
                    title={v.prompt ?? v.filename}>
                    <VideoThumb src={v.url} colors={colors} className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </SoundSheet>
        )}
      </AnimatePresence>
    </div>
  );
}

const VIDEO_KIND_LINE: Record<SoundForm['videoKind'], string> = {
  dub: 'Translates what is said into the languages you pick, with lip sync. Up to 3 minutes.',
  sound: 'Music and effects, timed to the picture.',
  music: 'Music only, scored to the picture.',
  sfx: 'Effects only (footsteps, impacts, ambience), mixed onto its own sound.',
};

const EMPTY_FORM: SoundForm = {
  prompt: '', lyrics: '', sfxPrompt: '', duration: null, variants: 1, engine: 'openart',
  videoKind: 'sound', sourceVideo: '', voiceMode: 'say', voice: '',
  recording: '', recordingName: '', recordingSeconds: null, ...EXTRA_DEFAULTS, plan: null,
  labTool: 'clean', source: '', stems: 2, designMode: 'new', lines: [],
  languages: [], lipsync: true, timing: [],
};

const LAB_LINE: Record<LabTool, string> = {
  clean: 'Keeps the voice and leaves the background behind. The cleaned take lands beside the original.',
  split: 'Splits the song into parts. Every part lands in the take\'s Tracks drawer.',
  transcribe: 'Writes out what is said, with who said it. The words stay with the file, ready to copy.',
  align: '',
};

const NEEDS: Record<string, string> = {
  song: 'Describe the song, or tap an idea above, to see the price.',
  music: 'Describe the music, or tap an idea above, to see the price.',
  effects: 'Describe the sound, or tap an idea above, to see the price.',
  video: 'Pick a video with the film icon to see the price.',
  dub: 'Pick a video and at least one language to see the price.',
  say: 'Pick a voice with the person icon and type the line to see the estimate.',
  change: 'Pick a voice and upload a recording to see the estimate.',
  design: 'Describe the voice in at least 20 characters to make previews.',
  remix: 'Pick a voice to remix and say how it should change.',
  dialogue: 'Write at least one line, each with its voice, to see the estimate.',
  clean: 'Pick a sound or video, or upload one, to see the estimate.',
  split: 'Pick a song, or upload one, to see the estimate.',
  transcribe: 'Pick a sound or video, or upload one, to see the estimate.',
  align: 'Pick a song and paste its exact words to see the estimate.',
};

function formatLength(seconds: number): string {
  if (seconds < 60) return `${seconds % 1 ? seconds.toFixed(1) : seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
