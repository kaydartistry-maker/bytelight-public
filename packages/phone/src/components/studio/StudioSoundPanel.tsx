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
  Clapperboard, FileText, Keyboard, ListMusic, Loader2, Mic, Music2, Settings2, Sparkles, UserRound, Wand2, X,
} from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { ThemeMode } from '../../types';
import { SegmentedControl } from '../../ui';
import { ACCENT_TEXT_COLOR_BY_THEME } from './constants';
import { SheetRow, SoundSheet } from './SoundSheet';
import { StarterRail } from './StarterRail';
import { VideoThumb } from './VideoThumb';
import {
  LENGTHS,
  STARTERS,
  buildSoundSetup,
  pricePill,
  priceKind,
  priceLine,
  settingsChips,
  type SoundForm,
  type SoundPrice,
  type SoundRoomTab,
  type SoundSetup,
  type StudioVoice,
} from './sound';

interface GalleryVideo { filename: string; url: string; prompt: string | null }
type Room = Exclude<SoundRoomTab, 'gallery'>;
type Sheet = 'settings' | 'lyrics' | 'voice' | 'video' | null;

const ROOM_INTRO: Record<Room, { title: string; line: string }> = {
  song: { title: 'Song', line: 'A full song with vocals. Bring your own lyrics or let it write them.' },
  music: { title: 'Music', line: 'Instrumental tracks: beds, loops, scores.' },
  effects: { title: 'Effects', line: 'One-off sounds and ambience, on OpenArt or ElevenLabs.' },
  video: { title: 'Video', line: 'Score one of your Studio videos with music, effects or both.' },
  voices: { title: 'Voices', line: 'Say a line in our voices, or change a recording into one.' },
};

const PLACEHOLDERS: Record<string, string> = {
  song: 'Describe the song: genre, mood, the voice, the instruments…',
  music: 'Describe the music: genre, mood, tempo, instruments…',
  effects: 'Describe the sound…',
  video: 'Describe the music (or leave it empty and it scores from what it sees)…',
  say: 'Type what they should say…',
};

export function StudioSoundPanel({ colors, themeMode, topSlot, room, start, afterCard, onStarted }: {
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
}) {
  const [form, setForm] = useState<SoundForm>(() => ({ ...EMPTY_FORM }));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [price, setPrice] = useState<SoundPrice | null>(null);
  const [priceError, setPriceError] = useState('');
  const [pricing, setPricing] = useState(false);
  const [running, setRunning] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [voices, setVoices] = useState<StudioVoice[] | null>(null);
  const [videos, setVideos] = useState<GalleryVideo[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const accentStyle = { backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] };
  const set = (patch: Partial<SoundForm>) => setForm((f) => ({ ...f, ...patch }));
  const intro = ROOM_INTRO[room];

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
          sourceVideo: s.sourceVideo ?? '',
          voiceMode: s.room === 'change' ? 'change' : 'say',
          voice: s.voice ?? '',
        });
  }, [start]);

  useEffect(() => { setNote(''); setError(''); setSheet(null); }, [room]);

  useEffect(() => {
    if (room !== 'voices' || voices) return;
    apiFetch('/api/studio/sound/voices')
      .then((r) => (r.ok ? r.json() : { voices: [] }))
      .then((d: { voices?: StudioVoice[] }) => setVoices(d.voices ?? []))
      .catch(() => setVoices([]));
  }, [room, voices]);

  useEffect(() => {
    if (room !== 'video') return;
    let alive = true;
    apiFetch('/api/studio/gallery')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: Array<{ filename: string; url: string; mediaType: string; prompt: string | null }> }) => {
        if (alive) setVideos((d.items ?? []).filter((i) => i.mediaType === 'video').map((i) => ({ filename: i.filename, url: i.url, prompt: i.prompt })));
      })
      .catch(() => { if (alive) setVideos([]); });
    return () => { alive = false; };
  }, [room]);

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
      set({ recording: d.token, recordingName: file.name, recordingSeconds: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const ring = { '--tw-ring-color': colors.accent } as CSSProperties;
  const changing = room === 'voices' && form.voiceMode === 'change';
  const starters = room === 'voices' ? [] : STARTERS[room];
  const lengthTool = room === 'effects' ? (form.engine === 'openart' ? 'text-to-sfx' : 'eleven-sfx') : room === 'song' ? 'text-to-song' : room === 'music' ? 'text-to-music' : null;
  const len = lengthTool ? LENGTHS[lengthTool] : null;
  const lengthValue = form.duration ?? len?.fallback ?? 0;
  const autoLength = room === 'effects' && form.engine === 'elevenlabs' && form.duration === null;
  const hasTakes = room === 'song' || room === 'music' || room === 'video' || (room === 'effects' && form.engine === 'openart');
  const hasSettings = !!len || hasTakes || room === 'effects';
  const pickedVoice = voices?.find((v) => v.id === form.voice);
  const pickedVideo = videos?.find((v) => v.filename === form.sourceVideo);
  const settingsParts = settingsChips(room, form, len ? (autoLength ? 'Auto length' : formatLength(lengthValue)) : null, hasTakes);
  const needs = NEEDS[room === 'voices' ? (changing ? 'change' : 'say') : room];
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

  return (
    <div className="bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4">
      {topSlot}
      <div className="space-y-4">
        <div className="flex items-center gap-2 px-1">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
            {ROOM_ICON[room]}
          </span>
          <div className="min-w-0">
            <p className={cn('text-sm font-semibold', colors.textMain)}>{intro.title}</p>
            <p className={cn('text-[11px]', colors.textMuted)}>{intro.line}</p>
          </div>
        </div>

        {/* The composer card */}
        <section className={cn('overflow-hidden rounded-3xl border shadow-lg backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
          <StarterRail colors={colors} ideas={starters} picked={form.prompt} onPick={(idea) => set({ prompt: idea })} />

          {/* Tool row: what's folded away, one tap each */}
          <div className="flex flex-wrap items-center gap-1 px-2 pt-2">
            {room === 'voices' && tool('say', <Keyboard className="h-4 w-4" />, 'Say it', () => set({ voiceMode: 'say' }), { on: !changing })}
            {room === 'voices' && tool('change', <Mic className="h-4 w-4" />, 'Change it', () => set({ voiceMode: 'change' }), { on: changing })}
            {room === 'voices' && tool('voice', <UserRound className="h-4 w-4" />, pickedVoice ? pickedVoice.name : 'Pick a voice', () => setSheet('voice'), { dot: !form.voice, showLabel: true })}
            {room === 'video' && tool('video', <Clapperboard className="h-4 w-4" />, pickedVideo ? 'Change video' : 'Pick a video', () => setSheet('video'), { dot: !form.sourceVideo, showLabel: true })}
            {room === 'song' && tool('lyrics', <FileText className="h-4 w-4" />, form.lyrics.trim() ? 'Your lyrics' : 'Lyrics', () => setSheet('lyrics'), { dot: !!form.lyrics.trim(), showLabel: true })}
            {room !== 'voices' && tool('wand', <Wand2 className="h-4 w-4" />, 'Improve the prompt', () => void enhance(), { busy: enhancing, disabled: !form.prompt.trim() })}
          </div>

          {/* The words, or the recording */}
          <div className="px-3 pb-2 pt-1">
            {changing ? (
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
                    <span className="block h-12 w-10 shrink-0 rounded-lg"><VideoThumb src={pickedVideo.url} colors={colors} className="h-full w-full object-cover" iconClassName="h-4 w-4" /></span>
                    <span className={cn('min-w-0 flex-1 truncate text-xs', colors.textMuted)}>{pickedVideo.prompt ?? pickedVideo.filename}</span>
                    <button type="button" onClick={() => set({ sourceVideo: '' })} className={cn('rounded-full p-1', colors.textMuted)} aria-label="Clear the video"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                <textarea value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} rows={5}
                  placeholder={PLACEHOLDERS[room === 'voices' ? 'say' : room]}
                  className={cn('w-full resize-none bg-transparent px-1 py-1 text-[15px] leading-relaxed placeholder:opacity-50 focus:outline-none', colors.textMain)}
                  style={ring} />
                {room === 'voices' && <p className={cn('text-right text-[11px]', colors.textMuted)}>{form.prompt.length} / 5000</p>}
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
            <button type="button" onClick={() => void make()} disabled={!setup || running || (price?.engine === 'openart' && price.affordable === false)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              style={accentStyle}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music2 className="h-4 w-4" />}
              Make
            </button>
          </div>
        </section>

        <p className={cn('-mt-2 px-1 text-[11px]', colors.textMuted)}>
          {!setup ? needs : priceError ? priceError : price ? priceLine(price) : ''}
        </p>
        {note && <p className={cn('px-1 text-xs', colors.textMain)}>{note}</p>}
        {error && <p className={cn('px-1 text-sm font-semibold', colors.textMain)}>{error}</p>}

        {afterCard}
      </div>

      <AnimatePresence>
        {sheet === 'settings' && (
          <SoundSheet colors={colors} title="Settings" hint={`${intro.title}: the price updates as you change these.`} onClose={() => setSheet(null)}>
            {room === 'effects' && (
              <SheetRow colors={colors} label="Engine">
                <SegmentedControl options={[{ value: 'openart', label: 'OpenArt' }, { value: 'elevenlabs', label: 'ElevenLabs' }]}
                  value={form.engine} onChange={(engine) => set({ engine, duration: null })} colors={colors} />
              </SheetRow>
            )}
            {room === 'video' && (
              <SheetRow colors={colors} label="Add">
                <SegmentedControl options={[{ value: 'sound', label: 'Sound' }, { value: 'music', label: 'Music' }, { value: 'sfx', label: 'SFX' }]}
                  value={form.videoKind} onChange={(videoKind) => set({ videoKind })} colors={colors} />
                <p className={cn('mt-2 text-[11px]', colors.textMuted)}>{VIDEO_KIND_LINE[form.videoKind]}</p>
              </SheetRow>
            )}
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
          <SoundSheet colors={colors} title="Voice" hint="The voices the chat uses." onClose={() => setSheet(null)}>
            <div className="space-y-1.5">
              {voices === null ? <p className={cn('text-xs', colors.textMuted)}>Loading voices…</p> : voices.map((v) => (
                <button key={v.id} type="button" disabled={!v.ready} onClick={() => { set({ voice: v.id }); setSheet(null); }}
                  className={cn('flex w-full items-center gap-3 rounded-2xl border p-3 text-left disabled:opacity-60', form.voice === v.id ? '' : colors.panelBorder)}
                  style={form.voice === v.id ? { borderColor: colors.accent } : undefined}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
                    <UserRound className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-sm font-semibold', colors.textMain)}>{v.name}</span>
                    <span className={cn('block text-[11px]', colors.textMuted)}>{v.ready ? 'Ready' : 'Set up voice: no ElevenLabs voice ID for the chat yet'}</span>
                  </span>
                </button>
              ))}
            </div>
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

const ROOM_ICON: Record<Room, ReactNode> = {
  song: <Music2 className="h-4 w-4" />,
  music: <ListMusic className="h-4 w-4" />,
  effects: <Sparkles className="h-4 w-4" />,
  video: <Clapperboard className="h-4 w-4" />,
  voices: <Mic className="h-4 w-4" />,
};

const VIDEO_KIND_LINE: Record<SoundForm['videoKind'], string> = {
  sound: 'Music and effects, timed to the picture.',
  music: 'Music only, scored to the picture.',
  sfx: 'Effects only (footsteps, impacts, ambience), mixed onto its own sound.',
};

const EMPTY_FORM: SoundForm = {
  prompt: '', lyrics: '', sfxPrompt: '', duration: null, variants: 1, engine: 'openart',
  videoKind: 'sound', sourceVideo: '', voiceMode: 'say', voice: '',
  recording: '', recordingName: '', recordingSeconds: null,
};

const NEEDS: Record<string, string> = {
  song: 'Describe the song, or tap an idea above, to see the price.',
  music: 'Describe the music, or tap an idea above, to see the price.',
  effects: 'Describe the sound, or tap an idea above, to see the price.',
  video: 'Pick a video with the film icon to see the price.',
  say: 'Pick a voice with the person icon and type the line to see the estimate.',
  change: 'Pick a voice and upload a recording to see the estimate.',
};

function formatLength(seconds: number): string {
  if (seconds < 60) return `${seconds % 1 ? seconds.toFixed(1) : seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
