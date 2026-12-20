// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What sits under each Sound room's composer, the way Create keeps its work
// on screen: the newest take playing in a results card, the queue while
// something runs, and a Recent sounds rail. Reads the same job list and the
// same gallery as everything else in Studio.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Captions, Check, ChevronDown, ChevronRight, Copy, Download, FileText, Layers, Loader2, Music2, Volume2 } from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { ThemeMode } from '../../types';
import { ACCENT_TEXT_COLOR_BY_THEME } from './constants';
import { filterGallery, galleryItemToImage } from './gallery-utils';
import { latestSoundResult, lyricsToSrt, soundJobsInQueue, speakerLines, takeCaption, tracksFor, wordsCopyText, type QueuedSoundJob, type SoundWords } from './sound';
import type { GeneratedImage } from './types';
import { SoundWave } from './SoundWave';
import { BLANK_POSTER, VideoThumb } from './VideoThumb';

const ROOM_NAMES: Record<string, string> = {
  song: 'Song', music: 'Music', effects: 'Sound effect', video: 'Video sound', say: 'Voice line', change: 'Changed voice',
  clean: 'Clean voice', split: 'Split song', transcribe: 'Speech to text', align: 'Timed lyrics', dialogue: 'Dialogue',
};

export function SoundStage({ colors, themeMode, kick, onDownload, onReuse, onOpenGallery }: {
  colors: ThemeColors;
  themeMode: ThemeMode;
  /** Changes when Make starts a run, so the queue shows it at once. */
  kick: number;
  onDownload: (item: GeneratedImage) => void;
  onReuse: (item: GeneratedImage) => void;
  onOpenGallery: () => void;
}) {
  const [recent, setRecent] = useState<GeneratedImage[]>([]);
  const [allItems, setAllItems] = useState<GeneratedImage[]>([]);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [queue, setQueue] = useState<QueuedSoundJob[]>([]);
  const [playing, setPlaying] = useState<GeneratedImage | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [media, setMedia] = useState<HTMLMediaElement | null>(null);

  const loadRecent = useCallback(async (selectNewest: boolean | string) => {
    try {
      const r = await apiFetch('/api/studio/gallery');
      if (!r.ok) return;
      const d = await r.json();
      const all: GeneratedImage[] = Array.isArray(d.items) ? d.items.map(galleryItemToImage) : [];
      setAllItems(all);
      const items = filterGallery(all, '', '', 'sound').slice(0, 30);
      setRecent(items);
      // A Lab run can finish on an older file (its words were added to it), so
      // the run's own file comes up when the stage knows it.
      const named = typeof selectNewest === 'string' ? all.find((i) => i.id === selectNewest) ?? null : null;
      setPlaying((cur) => (named ?? (selectNewest || !cur ? items[0] ?? null : items.find((i) => i.id === cur.id) ?? items[0] ?? null)));
    } catch { /* the rail stays as it was */ } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void loadRecent(false); }, [loadRecent]);

  // Watch the shared job list for Sound runs; when one finishes, the newest
  // take comes up in the results card.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let wasActive = false;
    const poll = async () => {
      let active = false;
      try {
        const r = await apiFetch('/api/studio/jobs');
        if (r.ok && alive) {
          const d = await r.json();
          const list = soundJobsInQueue(Array.isArray(d.jobs) ? d.jobs : []);
          active = list.length > 0;
          setQueue(list);
          if (wasActive && !active) void loadRecent(latestSoundResult(Array.isArray(d.jobs) ? d.jobs : []) ?? true);
          wasActive = active;
        }
      } catch { /* quiet: the tray still shows the job */ }
      if (alive && active) timer = window.setTimeout(poll, 1500);
    };
    void poll();
    return () => { alive = false; if (timer) window.clearTimeout(timer); };
  }, [kick, loadRecent]);

  const tracks = useMemo(() => tracksFor(playing, allItems), [playing, allItems]);
  useEffect(() => { setTracksOpen(false); }, [playing?.id]);
  const caption = useMemo(() => (playing ? takeCaption(playing.sound, playing.backend, ROOM_NAMES[playing.sound?.room ?? ''] ?? 'Sound') : ''), [playing]);
  const iconBtn = 'p-1.5 rounded-full transition-colors';
  const accent = { backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] };

  return (
    <div className="space-y-4">
      {/* The newest take, playing */}
      <section className={cn('overflow-hidden rounded-2xl border backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
        {playing ? (
          <div className="space-y-3 p-3">
            <div className="flex items-start gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={accent}>
                <Volume2 className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('line-clamp-2 text-sm font-medium', colors.textMain)}>{playing.prompt || ROOM_NAMES[playing.sound?.room ?? ''] || 'Sound'}</p>
                <p className={cn('text-[10px] uppercase tracking-wide', colors.textMuted)}>{caption}</p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => onDownload(playing)} className={iconBtn} style={accent} title="Download" aria-label="Download"><Download className="h-4 w-4" /></button>
                <button type="button" onClick={() => onReuse(playing)} className={iconBtn} style={accent} title="Reuse setup" aria-label="Reuse setup"><Copy className="h-4 w-4" /></button>
              </div>
            </div>
            {playing.mediaType === 'video'
              ? <video key={playing.id} src={playing.src} poster={BLANK_POSTER} className="w-full rounded-xl" controls playsInline />
              : (
                <>
                  <div className="px-1"><SoundWave colors={colors} seed={playing.id} media={media} /></div>
                  <audio key={playing.id} ref={setMedia} src={playing.src} className="w-full" controls />
                </>
              )}
            {playing.words?.speech && <WordsDrawer colors={colors} kind="speech" words={playing.words.speech} key={`s-${playing.id}`} />}
            {playing.words?.lyrics && <WordsDrawer colors={colors} kind="lyrics" words={playing.words.lyrics} key={`l-${playing.id}`} name={playing.prompt} />}
            {tracks.length > 0 && (
              <div className={cn('rounded-2xl border', colors.panelBorder)}>
                <button type="button" onClick={() => setTracksOpen((o) => !o)} aria-expanded={tracksOpen}
                  className={cn('flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold', colors.textMain)}>
                  <Layers className="h-4 w-4" style={{ color: colors.accent }} />
                  <span className="flex-1 text-left">Tracks ({tracks.length})</span>
                  <ChevronDown className={cn('h-4 w-4 transition-transform', tracksOpen && 'rotate-180')} />
                </button>
                {tracksOpen && (
                  <div className="space-y-2 px-3 pb-3">
                    {tracks.map((t) => (
                      <div key={t.id} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className={cn('text-[11px] font-medium uppercase tracking-wide', colors.textMuted)}>{t.sound?.track ?? 'Track'}</span>
                          <button type="button" onClick={() => onDownload(t)} className={iconBtn} style={accent} aria-label={`Download the ${t.sound?.track ?? 'track'}`}><Download className="h-3.5 w-3.5" /></button>
                        </div>
                        <audio src={t.src} className="h-9 w-full" controls preload="none" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className={cn('px-6 py-8 text-center', colors.textMuted)}>
            <SoundWave colors={colors} seed="empty-player" />
            <p className="mt-3 text-sm">{loaded ? 'Your sounds will play here' : 'Loading…'}</p>
          </div>
        )}
      </section>

      {/* The queue, while Sound runs */}
      {queue.length > 0 && (
        <div className={cn('rounded-2xl border p-3 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
          <label className={cn('mb-2 block text-xs font-medium uppercase tracking-wide', colors.textMuted)}>Queue ({queue.length})</label>
          <div className="space-y-1.5">
            {queue.map((job, i) => (
              <div key={job.id} className={cn('flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs', colors.panelBorder)}>
                {job.status === 'running'
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: colors.accent }} />
                  : <span className="h-2 w-2 rounded-full opacity-50" style={{ background: 'currentColor' }} />}
                <span className={cn('shrink-0', colors.textMain)}>{job.status === 'running' ? 'Making' : `#${i + 1} queued`}</span>
                <span className={cn('min-w-0 flex-1 truncate', colors.textMuted)}>{job.prompt}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent sounds */}
      <section className={cn('rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Music2 className="h-4 w-4" style={{ color: colors.accent }} />
            <div>
              <p className={cn('text-xs font-semibold uppercase tracking-[0.16em]', colors.textMain)}>Recent sounds</p>
              <p className={cn('text-[10px]', colors.textMuted)}>Newest {Math.min(recent.length, 30)}</p>
            </div>
          </div>
          <button type="button" onClick={onOpenGallery} className={cn('flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium', colors.textMuted)}>
            Gallery <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
        {recent.length === 0 ? (
          <p className={cn('w-full rounded-xl border border-dashed py-5 text-center text-xs', colors.panelBorder, colors.textMuted)}>
            Nothing here yet. Your first sound lands here.
          </p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {recent.map((item) => {
              const selected = playing?.id === item.id;
              return (
                <button key={item.id} type="button" onClick={() => setPlaying(item)}
                  className={cn('flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 p-1 transition-opacity',
                    colors.panelBg, selected ? 'opacity-100' : cn(colors.panelBorder, 'opacity-75'))}
                  style={selected ? { borderColor: colors.accent } : undefined}
                  aria-label={`Play ${item.prompt || ROOM_NAMES[item.sound?.room ?? ''] || 'sound'}`}>
                  {item.mediaType === 'video'
                    ? <span className="block h-full w-full rounded-lg"><VideoThumb src={item.src} colors={colors} className="h-full w-full object-cover" iconClassName="h-4 w-4" /></span>
                    : (
                      <>
                        <Music2 className="h-4 w-4" style={{ color: colors.accent }} />
                        <span className={cn('line-clamp-2 text-center text-[9px] leading-tight', colors.textMain)}>{ROOM_NAMES[item.sound?.room ?? ''] ?? 'Sound'}</span>
                      </>
                    )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/** Audio Lab's words under a take: the transcript by speaker, or the timed
 *  lyrics, with Copy, and for lyrics a caption file to download. */
function WordsDrawer({ colors, kind, words, name }: { colors: ThemeColors; kind: 'speech' | 'lyrics'; words: SoundWords; name?: string }) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const lines = kind === 'speech' ? speakerLines(words) : words.text.split('\n').map((text) => ({ speaker: null, text }));
  const copy = async () => {
    try { await navigator.clipboard.writeText(wordsCopyText(words, kind)); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* the words stay on screen to select */ }
  };
  const captions = () => {
    const blob = new Blob([lyricsToSrt(words)], { type: 'application/x-subrip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name || 'lyrics').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'lyrics'}.srt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const btn = cn('flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium', colors.textMain);
  const tint = { background: `color-mix(in srgb, ${colors.accent} 14%, transparent)` };
  return (
    <div className={cn('rounded-2xl border', colors.panelBorder)}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className={cn('flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold', colors.textMain)}>
        {kind === 'speech' ? <FileText className="h-4 w-4" style={{ color: colors.accent }} /> : <Captions className="h-4 w-4" style={{ color: colors.accent }} />}
        <span className="flex-1 text-left">{kind === 'speech' ? 'Words' : 'Timed lyrics'}</span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3">
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {lines.map((l, i) => (
              <p key={i} className={cn('select-text text-xs leading-relaxed', colors.textMain)}>
                {l.speaker && <span className="mr-1 font-semibold" style={{ color: colors.accent }}>{l.speaker}:</span>}
                {l.text}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void copy()} className={btn} style={tint}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
            {kind === 'lyrics' && (
              <button type="button" onClick={captions} className={btn} style={tint}>
                <Download className="h-3.5 w-3.5" /> Captions (SRT)
              </button>
            )}
            {typeof words.charged === 'number' && <span className={cn('self-center text-[10px]', colors.textMuted)}>{words.charged.toLocaleString()} credits charged</span>}
          </div>
        </div>
      )}
    </div>
  );
}
