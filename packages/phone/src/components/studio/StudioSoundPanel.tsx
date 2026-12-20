// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Studio's Sound side: Song, Music, Effects, Video and Voices. Each room shows
// its price before anything runs (OpenArt's own free check, or a labeled
// ElevenLabs estimate), and Make puts the run in the same queue and gallery
// as pictures. Colors come from the theme only.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Loader2, Music2, Upload, Wand2 } from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { ThemeMode } from '../../types';
import { SegmentedControl } from '../../ui';
import { ACCENT_TEXT_COLOR_BY_THEME } from './constants';
import {
  LENGTHS,
  buildSoundSetup,
  priceLine,
  type SoundForm,
  type SoundPrice,
  type SoundRoomTab,
  type SoundSetup,
  type StudioVoice,
} from './sound';

interface GalleryVideo { filename: string; url: string; prompt: string | null }

export function StudioSoundPanel({ colors, themeMode, topSlot, room, start }: {
  colors: ThemeColors;
  themeMode: ThemeMode;
  /** The Studio's side switch and Sound tabs, shown above the room. */
  topSlot: ReactNode;
  room: Exclude<SoundRoomTab, 'gallery'>;
  /** Use prompt / Reuse setup / Add sound: fills the room once per nonce. */
  start?: { setup: Partial<SoundSetup>; promptOnly: boolean; nonce: number } | null;
}) {
  const [form, setForm] = useState<SoundForm>(() => ({ ...EMPTY_FORM }));
  const [price, setPrice] = useState<SoundPrice | null>(null);
  const [priceError, setPriceError] = useState('');
  const [pricing, setPricing] = useState(false);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [voices, setVoices] = useState<StudioVoice[] | null>(null);
  const [videos, setVideos] = useState<GalleryVideo[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const accentStyle = { backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] };
  const set = (patch: Partial<SoundForm>) => setForm((f) => ({ ...f, ...patch }));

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
      if (!r.ok) throw new Error(typeof d.error === 'string' ? d.error : 'Could not start it.');
      setNote('Started. It shows in the queue, then in the gallery.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start it.');
    } finally {
      setRunning(false);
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

  const fieldClass = cn('w-full rounded-lg border px-3 py-2 text-sm resize-none', colors.panelBg, colors.panelBorder, colors.textMain, 'placeholder:opacity-50 focus:outline-none focus:ring-2');
  const ring = { '--tw-ring-color': colors.accent } as CSSProperties;
  const label = (text: string) => <label className={cn('mb-1.5 block text-xs font-medium uppercase tracking-wide', colors.textMuted)}>{text}</label>;
  const panel = cn('space-y-3 rounded-2xl border p-3 backdrop-blur-md', colors.panelBg, colors.panelBorder);

  const lengthTool = room === 'effects' ? (form.engine === 'openart' ? 'text-to-sfx' : 'eleven-sfx') : room === 'song' ? 'text-to-song' : room === 'music' ? 'text-to-music' : null;
  const len = lengthTool ? LENGTHS[lengthTool] : null;
  const lengthValue = form.duration ?? len?.fallback ?? 0;

  return (
    <div className="bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4">
      {topSlot}
      <div className="space-y-4">
        {room === 'effects' && (
          <div className={panel}>
            {label('Engine')}
            <SegmentedControl
              options={[{ value: 'openart', label: 'OpenArt' }, { value: 'elevenlabs', label: 'ElevenLabs' }]}
              value={form.engine}
              onChange={(engine) => set({ engine, duration: null })}
              colors={colors}
            />
          </div>
        )}

        {room === 'video' && (
          <div className={panel}>
            {label('Video')}
            {videos === null ? (
              <p className={cn('text-xs', colors.textMuted)}>Loading your videos…</p>
            ) : videos.length === 0 ? (
              <p className={cn('text-xs', colors.textMuted)}>No Studio videos yet. Make one in Visual, then come back.</p>
            ) : (
              <div className="scrollbar-hide flex gap-2 overflow-x-auto pb-1">
                {videos.map((v) => (
                  <button key={v.filename} type="button" onClick={() => set({ sourceVideo: v.filename })}
                    className={cn('relative h-24 w-20 shrink-0 overflow-hidden rounded-xl border-2', colors.panelBorder)}
                    style={form.sourceVideo === v.filename ? { borderColor: colors.accent } : undefined}
                    title={v.prompt ?? v.filename}>
                    <video src={`${v.url}#t=0.1`} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                  </button>
                ))}
              </div>
            )}
            {label('Add')}
            <SegmentedControl
              options={[{ value: 'sound', label: 'Sound' }, { value: 'music', label: 'Music' }, { value: 'sfx', label: 'SFX' }]}
              value={form.videoKind}
              onChange={(videoKind) => set({ videoKind })}
              colors={colors}
            />
            <p className={cn('text-[11px]', colors.textMuted)}>
              {form.videoKind === 'sound' ? 'Music and effects, timed to the picture. Leave the words empty and OpenArt scores it from what it sees.'
                : form.videoKind === 'music' ? 'Music only, scored to the picture.'
                  : 'Effects only (footsteps, impacts, ambience), mixed onto its own sound.'}
            </p>
          </div>
        )}

        {room === 'voices' && (
          <div className={panel}>
            <SegmentedControl
              options={[{ value: 'say', label: 'Say it' }, { value: 'change', label: 'Change it' }]}
              value={form.voiceMode}
              onChange={(voiceMode) => set({ voiceMode })}
              colors={colors}
            />
            {label('Voice')}
            <div className="flex flex-wrap gap-1.5">
              {voices === null ? <span className={cn('text-xs', colors.textMuted)}>Loading voices…</span> : voices.map((v) => (
                <button key={v.id} type="button" disabled={!v.ready} onClick={() => set({ voice: v.id })}
                  className={cn('rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-60', colors.panelBorder, form.voice !== v.id && cn(colors.panelBg, colors.textMain))}
                  style={form.voice === v.id ? { background: colors.accent, color: 'var(--bytelight-on-accent)', borderColor: colors.accent } : undefined}>
                  {v.name}{v.ready ? '' : ' · Set up voice'}
                </button>
              ))}
            </div>
            {voices && voices.some((v) => !v.ready) && (
              <p className={cn('text-[11px]', colors.textMuted)}>A voice that says Set up voice has no ElevenLabs voice ID for the chat yet.</p>
            )}
          </div>
        )}

        {/* Words */}
        {!(room === 'voices' && form.voiceMode === 'change') && (
          <div className={panel}>
            {label(room === 'voices' ? 'The line' : room === 'video' ? (form.videoKind === 'sound' ? 'Music (optional)' : 'Words (optional)') : room === 'effects' ? 'The sound' : room === 'song' ? 'The song' : 'The music')}
            <textarea value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} rows={room === 'voices' ? 4 : 3}
              placeholder={PLACEHOLDERS[room === 'voices' ? 'voices' : room]} className={fieldClass} style={ring} />
            {room === 'voices' && <p className={cn('text-right text-[11px]', colors.textMuted)}>{form.prompt.length} / 5000</p>}
            {room === 'video' && form.videoKind === 'sound' && (
              <>
                {label('Effects (optional)')}
                <textarea value={form.sfxPrompt} onChange={(e) => set({ sfxPrompt: e.target.value })} rows={2}
                  placeholder="a can opening, then pouring" className={fieldClass} style={ring} />
              </>
            )}
            {room === 'song' && (
              <>
                {label('Lyrics (optional)')}
                <textarea value={form.lyrics} onChange={(e) => set({ lyrics: e.target.value })} rows={5}
                  placeholder={'[Verse]\nLeave empty and it writes its own words'} className={fieldClass} style={ring} />
              </>
            )}
          </div>
        )}

        {room === 'voices' && form.voiceMode === 'change' && (
          <div className={panel}>
            {label('Your recording')}
            <input ref={fileRef} type="file" accept="audio/*,video/mp4,video/webm" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadRecording(f); }} />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
              className={cn('flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium', colors.panelBorder, colors.textMain)}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {form.recording ? 'Upload a different recording' : 'Upload recording'}
            </button>
            {recordingUrl && (
              <>
                <p className={cn('truncate text-xs', colors.textMuted)}>{form.recordingName}</p>
                <audio src={recordingUrl} controls className="w-full"
                  onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) set({ recordingSeconds: Math.round(d * 10) / 10 }); }} />
              </>
            )}
          </div>
        )}

        {/* Length and takes */}
        {(len || room === 'video') && (
          <div className={panel}>
            {len && (
              <>
                <div className="flex items-baseline justify-between">
                  {label('Length')}
                  <span className={cn('text-xs font-semibold', colors.textMain)}>
                    {room === 'effects' && form.engine === 'elevenlabs' && form.duration === null ? 'ElevenLabs picks' : formatLength(lengthValue)}
                  </span>
                </div>
                <input type="range" min={len.min} max={len.max} step={len.step} value={lengthValue}
                  onChange={(e) => set({ duration: Number(e.target.value) })} className="w-full" style={{ accentColor: colors.accent }} />
              </>
            )}
            {(room === 'song' || room === 'music' || room === 'video' || (room === 'effects' && form.engine === 'openart')) && (
              <>
                {label('Takes')}
                <SegmentedControl
                  options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]}
                  value={String(form.variants)}
                  onChange={(v) => set({ variants: Number(v) })}
                  colors={colors}
                />
                {form.variants > 1 && <p className={cn('text-[11px]', colors.textMuted)}>Each take is charged in full.</p>}
              </>
            )}
          </div>
        )}

        <button type="button" onClick={() => void make()} disabled={!setup || running || (price?.engine === 'openart' && price.affordable === false)}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50"
          style={accentStyle}>
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : room === 'voices' ? <Wand2 className="h-4 w-4" /> : <Music2 className="h-4 w-4" />}
          {MAKE_LABEL[room === 'voices' ? (form.voiceMode === 'change' ? 'change' : 'say') : room]}
        </button>
        <p className={cn('-mt-2 text-center text-[11px]', colors.textMuted)}>
          {!setup ? NEEDS[room === 'voices' ? (form.voiceMode === 'change' ? 'change' : 'say') : room]
            : pricing ? 'Checking the price…'
              : priceError ? priceError
                : price ? priceLine(price) : ''}
        </p>
        {note && <p className={cn('text-center text-xs', colors.textMain)}>{note}</p>}
        {error && <p className={cn('text-center text-sm font-semibold', colors.textMain)}>{error}</p>}
      </div>
    </div>
  );
}

const EMPTY_FORM: SoundForm = {
  prompt: '', lyrics: '', sfxPrompt: '', duration: null, variants: 1, engine: 'openart',
  videoKind: 'sound', sourceVideo: '', voiceMode: 'say', voice: '',
  recording: '', recordingName: '', recordingSeconds: null,
};

const PLACEHOLDERS: Record<string, string> = {
  song: 'an upbeat synth-pop song with a bright vocal',
  music: 'a calm lo-fi beat with soft piano',
  effects: 'heavy rain on a tin roof, distant thunder',
  video: 'a warm acoustic track that builds',
  voices: 'Type what they should say',
};

const MAKE_LABEL: Record<string, string> = {
  song: 'Make the song', music: 'Make the music', effects: 'Make the sound', video: 'Add the sound',
  say: 'Say it', change: 'Change my voice',
};

const NEEDS: Record<string, string> = {
  song: 'Describe the song to see the price.',
  music: 'Describe the music to see the price.',
  effects: 'Say what the sound is to see the price.',
  video: 'Pick a video to see the price.',
  say: 'Pick a voice and type the line to see the estimate.',
  change: 'Pick a voice and upload a recording to see the estimate.',
};

function formatLength(seconds: number): string {
  if (seconds < 60) return `${seconds % 1 ? seconds.toFixed(1) : seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
