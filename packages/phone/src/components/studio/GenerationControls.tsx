// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0.
// Modified by ByteLight.
import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, Loader2, Plus, X, User, Palette, Wand2, Star, ChevronRight, Film, Mountain, Dices } from 'lucide-react';
import { cn } from '../../lib/utils';
import { SegmentedControl } from '../../ui';
import { apiFetch } from '../../bytelight';
import type { Look } from './spellbook/shared';
import type { Backend, GenerationControlsProps } from './types';
import { ACCENT_TEXT_COLOR_BY_THEME, CODEX_MODELS, ANTIGRAVITY_MODELS, SIZE_PRESETS, MIN_DIMENSION, MAX_DIMENSION, clampDimension } from './constants';
import { OpenArtModelSheet } from './OpenArtModelSheet';
import {
  clipPriceQuery, hasSound, isNewModel, isUsualClip, parseOpenArtKey, pickMode, priceLine, qualityName, refusedClip, settleClip, useClipPrice, useOpenArtForm, usesFaces,
} from './openart';
import { thumbSrc } from '../../lib/thumb';
import { MagePicker, useMageCatalog } from './mage';
import { RefPickChip, refRoleTitle } from './RefPickChip';
import { PromptGamePanel, PromptPreview } from './PromptTools';
import { MAX_SETTINGS, refRole } from './ref-picks';

/** How many pictures a render would send, as the house counts them: up to
 *  two per subject for pictures (one for video), one-offs, start, then the
 *  settings / props (up to three) on top. */
export function countRenderRefs(opts: {
  subjectRefCounts: number[]; oneOffs: number; settings: number; start: boolean; media: 'image' | 'video';
}): number {
  const perSubject = opts.media === 'video' ? 1 : 2;
  const cast = opts.subjectRefCounts.reduce((n, c) => n + Math.min(perSubject, c), 0);
  return Math.min(8, (opts.start ? 1 : 0) + cast + opts.oneOffs) + Math.min(MAX_SETTINGS, Math.max(0, opts.settings));
}

const BACKEND_BUTTONS: ReadonlyArray<{ key: Backend; label: string }> = [
  { key: 'codex', label: 'Codex' },
  { key: 'antigravity', label: 'Gemini' },
  { key: 'openart', label: 'OpenArt' },
  { key: 'mage', label: 'Mage' },
];

// A size field holds what you typed until you leave it. Clamping on every
// keystroke made the box impossible to type into: the 9 on the way to 906
// became the 256 minimum, the next digit landed on that, and an emptied box
// refilled itself instantly — so pasting a finished number was the only way in.
// The draft owns the text while it has focus; the clamp waits for blur.
function DimensionInput({ value, onCommit, placeholder, className }: {
  value: number;
  onCommit: (next: number) => void;
  placeholder: string;
  className: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const typed = parseInt(draft ?? '', 10);
    onCommit(Number.isFinite(typed) ? clampDimension(typed) : value);
    setDraft(null);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      value={draft ?? String(value)}
      onChange={e => {
        setDraft(e.target.value);
        // Keep the parent current without clamping, so tapping Generate can
        // never read a stale number if blur has not landed yet.
        const typed = parseInt(e.target.value, 10);
        if (Number.isFinite(typed)) onCommit(typed);
      }}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className={className}
      placeholder={placeholder}
      min={MIN_DIMENSION}
      max={MAX_DIMENSION}
    />
  );
}

/** The Spellbook's looks, for Create's style picker. "Keep the picture's
 *  look" only means something with a dropped picture, so Create leaves it out. */
function useCreateLooks(refreshKey: unknown): Look[] {
  const [looks, setLooks] = useState<Look[]>([]);
  useEffect(() => {
    let alive = true;
    apiFetch('/api/studio/spellbook/looks')
      .then((r) => (r.ok ? r.json() : { looks: [] }))
      .then((d: { looks?: Look[] }) => { if (alive) setLooks((d.looks ?? []).filter((l) => !l.keepPicture)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [refreshKey]);
  return looks;
}

/** One look as a little picture tile. Create's look picker and the Spellbook's share it. */
export function LookTile({ look, selected, accent, colors, onPick }: {
  look: Look | null; selected: boolean; accent: string;
  colors: { panelBorder: string; textMuted: string }; onPick: () => void;
}) {
  const thumb = look?.imageUrls?.[0];
  return (
    <button type="button" onClick={onPick} title={look?.recipe || undefined}
      className={cn('flex w-16 shrink-0 flex-col items-center gap-1 text-[11px] leading-tight', selected ? '' : colors.textMuted)}
      style={selected ? { color: accent } : undefined}>
      <span className={cn('relative block h-14 w-14 overflow-hidden rounded-xl border-2', selected ? '' : colors.panelBorder)}
        style={selected ? { borderColor: accent } : undefined}>
        {thumb
          ? <img src={thumb} alt="" className="h-full w-full object-cover" />
          : <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white/10 to-white/0">
              <Palette className="h-4 w-4 opacity-60" />
            </span>}
        {look?.favorite && <Star className="absolute right-0.5 top-0.5 h-3 w-3 drop-shadow" fill="currentColor" style={{ color: accent }} />}
      </span>
      <span className="line-clamp-2 w-full text-center">{look ? look.name : 'None'}</span>
    </button>
  );
}

export function GenerationControls({
  colors, themeMode,
  backend, setBackend,
  codexModel, setCodexModel,
  agyModel, setAgyModel,
  mageModel, setMageModel,
  openartModel, setOpenartModel,
  size, setSize,
  customWidth, setCustomWidth,
  customHeight, setCustomHeight,
  drawers, selectedSubjects, selectedSettings, cycleReference, wordSubjects, toggleWords, defaultLookApplied, removeReference, oneOffRefs, setOneOffRefs, addOneOffRefs, showSubjects, setShowSubjects,
  prompt, setPrompt,
  selectedStyle, setSelectedStyle,
  onNewLook,
  showStylePicker, setShowStylePicker,
  generating, handleGenerate,
  enhancing, handleEnhance,
  error,
  openart, settingUpload, setSettingUpload, uploadSettingPicture, animateStart, setAnimateStart, clipPick, setClipPick, notice,
}: GenerationControlsProps) {
  const [showModelSheet, setShowModelSheet] = useState(false);
  const mageCatalog = useMageCatalog(backend === 'mage');
  const pickedKey = parseOpenArtKey(openartModel);
  const catalog = openart.catalog;
  const pickedModel = pickedKey ? catalog?.models.find((m) => m.id === pickedKey.id) ?? null : null;
  const media = pickedKey?.media ?? 'image';
  const animating = !!animateStart && media === 'video';
  const refCount = countRenderRefs({
    // Someone sent as words sends no photos.
    subjectRefCounts: selectedSubjects.filter((slug) => !wordSubjects.includes(slug)).map((slug) => drawers.find((d) => d.slug === slug)?.refs.length ?? 0),
    oneOffs: oneOffRefs.length,
    settings: selectedSettings.length + (settingUpload ? 1 : 0),
    start: animating,
    media,
  });
  const mode = pickedModel ? pickMode(pickedModel, media, refCount > 0, animating ? 'image2video' : undefined) : null;
  const { form: refLimit, reading: readingForm } = useOpenArtForm(backend === 'openart' ? pickedModel?.id ?? null : null, mode?.mode ?? null);
  // A clip's length and quality: only what this model offers, and what shows
  // here is exactly what Generate sends.
  const makingClip = backend === 'openart' && media === 'video' && !!mode;
  const clipOffers = makingClip ? refLimit?.clip ?? null : null;
  const clip = clipOffers ? settleClip(clipOffers, clipPick) : null;
  const { price: clipPrice, asking: askingPrice } = useClipPrice(clip && pickedModel && mode ? clipPriceQuery(pickedModel.id, mode.mode, clip) : null);
  // The catalog's price is for the model's usual clip, so it only stands in
  // for OpenArt's own answer when that is what's picked.
  const listPrice = !clip || !clipOffers || isUsualClip(clipOffers, clip);
  const cost = backend !== 'openart' || !mode ? null : clipPrice?.credits ?? (listPrice ? mode.credits : null);
  // OpenArt won't make this pair, or its price for it isn't in yet: nothing to send.
  const refused = clip && clipPrice?.refused ? refusedClip(pickedModel?.name ?? 'This model', clip) : null;
  const holdClip = (makingClip && readingForm) || !!refused || (askingPrice && !listPrice);
  const affordable = clipPrice?.affordable ?? (listPrice ? mode?.affordable : undefined);
  const balance = clipPrice?.balance ?? catalog?.balance ?? null;
  const settingCount = selectedSettings.length + (settingUpload ? 1 : 0);
  const hasSetting = settingCount > 0;
  const picks = { people: selectedSubjects, settings: selectedSettings };
  let refNote: string | null = null;
  if (backend === 'openart' && pickedModel && mode) {
    if (refCount > 0 && mode.mode.startsWith('text2')) {
      refNote = `${pickedModel.name} doesn't take pictures for ${media === 'video' ? 'video' : 'this'}, so your references will be left out.`;
    } else if (refLimit && refLimit.startFrameOnly && hasSetting && refCount > settingCount) {
      refNote = `${pickedModel.name} starts from one picture, so the setting picture${settingCount === 1 ? '' : 's'} will be left out.`;
    } else if (refLimit && refCount > refLimit.maxRefs) {
      refNote = `${pickedModel.name} takes up to ${refLimit.maxRefs} picture${refLimit.maxRefs === 1 ? '' : 's'}; ${refCount - refLimit.maxRefs} will be left out${hasSetting ? ' (people go first, then settings)' : ''}.`;
    }
  }
  const needsPicture = backend === 'openart' && pickedModel && !mode;
  // Refetch each time the picker opens, so a look made a moment ago shows up.
  const looks = useCreateLooks(showStylePicker);
  const favorites = useMemo(() => looks.filter((l) => l.favorite), [looks]);
  const picked = looks.find((l) => l.id === selectedStyle) ?? null;

  // A setup reused from an older picture may name a style by its old preset
  // name; those presets are starter looks now, so map the name to the look.
  useEffect(() => {
    if (!selectedStyle || !looks.length || looks.some((l) => l.id === selectedStyle)) return;
    const byName = looks.find((l) => l.name.toLowerCase() === selectedStyle.toLowerCase());
    setSelectedStyle(byName?.id ?? '');
  }, [looks, selectedStyle, setSelectedStyle]);

  // Her default look really is the default: Create opens on it, once per
  // visit. Picking another, or none, afterwards is hers to keep.
  useEffect(() => {
    if (defaultLookApplied.current || !looks.length) return;
    defaultLookApplied.current = true;
    if (selectedStyle) return;
    const fallback = looks.find((l) => l.isDefault);
    if (fallback) setSelectedStyle(fallback.id);
  }, [looks, selectedStyle, setSelectedStyle, defaultLookApplied]);

  const pick = (id: string) => { setSelectedStyle(id); setShowStylePicker(false); };
  const [showGame, setShowGame] = useState(false);
  // Exactly what Generate would send right now, for Preview.
  const previewRequest = () => {
    const art = backend === 'openart' ? parseOpenArtKey(openartModel) : null;
    return {
      prompt,
      subjects: selectedSubjects.length ? selectedSubjects : undefined,
      wordSubjects: wordSubjects.length ? wordSubjects.filter((slug) => selectedSubjects.includes(slug)) : undefined,
      lookId: selectedStyle || undefined,
      backend,
      ...(backend === 'codex' ? { codexModel } : {}),
      ...(art ? { openartModel: art.id } : {}),
    };
  };

  return (
    <div className={cn("p-4 rounded-2xl border backdrop-blur-md space-y-4", colors.panelBg, colors.panelBorder)}>
      {/* Backend Picker */}
      <div>
        <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Backend</label>
        {/* One row that scrolls sideways inside the card, like the Studio's
            tabs, so a fourth engine never hangs off the edge. */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          {BACKEND_BUTTONS.map(({ key, label }) => {
            const selected = backend === key;
            return (
              <button
                key={key}
                onClick={() => setBackend(key)}
                className={cn(
                  "shrink-0 px-4 py-2 rounded-lg border text-sm font-medium transition-colors",
                  selected ? "border-current" : cn(colors.panelBorder, colors.textMuted),
                )}
                style={selected ? { borderColor: colors.accent, color: colors.accent } : undefined}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Model Picker (Codex/GPT) */}
      {backend === 'codex' && (
        <div>
          <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>GPT Model</label>
          <select
            value={codexModel}
            onChange={(e) => setCodexModel(e.target.value)}
            className={cn("w-full px-3 py-2 rounded-lg border text-sm", colors.panelBg, colors.panelBorder, colors.textMain, "focus:outline-none focus:ring-2")}
            style={{ '--tw-ring-color': colors.accent } as CSSProperties}
          >
            {CODEX_MODELS.map(m => (
              <option key={m.id} value={m.id}>{m.name} — {m.desc}</option>
            ))}
          </select>
        </div>
      )}

      {/* Model Picker (Antigravity/Gemini) */}
      {backend === 'antigravity' && (
        <div>
          <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Gemini Model</label>
          <select
            value={agyModel}
            onChange={(e) => setAgyModel(e.target.value)}
            className={cn("w-full px-3 py-2 rounded-lg border text-sm", colors.panelBg, colors.panelBorder, colors.textMain, "focus:outline-none focus:ring-2")}
            style={{ '--tw-ring-color': colors.accent } as CSSProperties}
          >
            {ANTIGRAVITY_MODELS.map(m => (
              <option key={m.id} value={m.id}>{m.name} — {m.desc}</option>
            ))}
          </select>
        </div>
      )}

      {backend === 'mage' && (
        <MagePicker colors={colors} catalog={mageCatalog} mageModel={mageModel} setMageModel={setMageModel} />
      )}

      {/* OpenArt: credits + model sheet */}
      {backend === 'openart' && (
        <div className="space-y-2">
          <div className={cn('flex items-center justify-between rounded-xl border px-3 py-2 text-sm', colors.panelBorder)}>
            <span className={colors.textMuted}>Your credits</span>
            <span className="font-semibold" style={{ color: '#f5c96a' }}>
              {balance !== null ? `${balance.toLocaleString()} ✦` : catalog?.signedOut ? 'not signed in' : catalog?.stale ? 'unknown' : '…'}
              {catalog?.plan ? <span className={cn('ml-1 font-normal', colors.textMuted)}>{catalog.plan}</span> : null}
            </span>
          </div>
          <div>
            <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>OpenArt Model</label>
            <button type="button" onClick={() => setShowModelSheet(true)}
              className={cn('flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left')}
              style={{ borderColor: colors.accent }}>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-sm font-semibold', colors.textMain)}>
                  {pickedModel?.name ?? pickedKey?.id ?? 'Pick a model'}
                  {pickedModel && isNewModel(pickedModel.id) && <span className="ml-1 rounded-md px-1.5 py-px align-middle text-[9px] font-bold uppercase" style={{ background: 'rgba(255,122,198,.9)', color: '#2a0d1f' }}>New</span>}
                </span>
                <span className={cn('block truncate text-xs', colors.textMuted)}>
                  {media === 'video' ? 'Video' : 'Pictures'}
                  {pickedModel ? ` · ${pickedModel.description}` : ''}
                  {pickedModel && media === 'video' && hasSound(pickedModel) ? ' · sound' : ''}
                  {pickedModel && usesFaces(pickedModel, media) ? '' : pickedModel ? ' · no faces' : ''}
                </span>
              </span>
              {pickedModel && (
                <span className="shrink-0 text-right text-xs font-semibold" style={{ color: '#f5c96a' }}>
                  {priceLine(pickedModel, media).base ?? '–'} ✦
                  {priceLine(pickedModel, media).withRefs !== null && <span className={cn('block text-[10px] font-normal', colors.textMuted)}>{priceLine(pickedModel, media).withRefs} w/ refs</span>}
                </span>
              )}
              <ChevronRight className={cn('h-4 w-4 shrink-0', colors.textMuted)} />
            </button>
          </div>
          {animateStart && (
            <div className={cn('flex items-center gap-2 rounded-xl border p-2', colors.panelBorder)}>
              <img src={thumbSrc(animateStart.src, 256)} alt="" className="h-12 w-12 rounded-lg object-cover" />
              <div className="min-w-0 flex-1 text-xs">
                <div className={cn('flex items-center gap-1 font-semibold', colors.textMain)}><Film className="h-3.5 w-3.5" /> Animate this picture</div>
                <div className={colors.textMuted}>{media === 'video' ? 'It becomes the first frame of the clip.' : 'Pick a Video model to animate it.'}</div>
              </div>
              <button type="button" onClick={() => setAnimateStart(null)} className={cn('rounded-full p-1.5', colors.textMuted)} title="Stop animating this picture"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      )}

      {/* A clip's length and quality, from the model's own form */}
      {makingClip && !clip && (
        <p className={cn('text-[11px]', colors.textMuted)}>
          {readingForm ? 'Reading the lengths and qualities this model has…' : "OpenArt didn't say which lengths and qualities this model has, so a clip made now gets the model's usual ones."}
        </p>
      )}
      {clip && clipOffers && clip.seconds !== null && (
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <label htmlFor="bytelight-studio-clip-length" className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>Length</label>
            <span className={cn('text-xs font-semibold', colors.textMain)}>{clip.seconds} seconds</span>
          </div>
          <input
            id="bytelight-studio-clip-length"
            type="range"
            min={0}
            max={clipOffers.seconds.length - 1}
            value={clipOffers.seconds.indexOf(clip.seconds)}
            onChange={(e) => setClipPick({ seconds: clipOffers.seconds[Number(e.target.value)] })}
            aria-valuetext={`${clip.seconds} seconds`}
            className="w-full"
            style={{ accentColor: colors.accent }}
          />
          <div className={cn('flex justify-between text-[10px]', colors.textMuted)}>
            <span>{clipOffers.seconds[0]}s</span>
            <span>{clipOffers.seconds[clipOffers.seconds.length - 1]}s</span>
          </div>
        </div>
      )}
      {clip && clipOffers && clip.quality !== null && (
        <div>
          <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Quality</label>
          <SegmentedControl
            options={clipOffers.qualities.map((q) => ({ value: q, label: qualityName(q) }))}
            value={clip.quality}
            onChange={(quality) => setClipPick({ quality })}
            colors={colors}
          />
        </div>
      )}

      {/* Size */}
      <div>
        <label className={cn("block text-xs font-medium mb-1.5 uppercase tracking-wide", colors.textMuted)}>Size</label>
        <div className="flex gap-1.5 flex-wrap">
          {SIZE_PRESETS.map(p => (
            <button
              key={p.label}
              onClick={() => setSize(p.value)}
              className={cn("px-2.5 py-1 rounded-full text-xs font-medium border transition-colors", size === p.value ? "border-current" : cn(colors.panelBorder, colors.textMuted))}
              style={size === p.value ? { borderColor: colors.accent, color: colors.accent } : undefined}
              title={p.dims}
            >
              {p.label}
            </button>
          ))}
        </div>
        {size === 'custom' && (
          <div className="flex gap-2 mt-2 items-center">
            <DimensionInput
              value={customWidth}
              onCommit={setCustomWidth}
              placeholder="Width"
              className={cn("w-20 px-2 py-1 rounded text-xs border", colors.panelBg, colors.panelBorder, colors.textMain)}
            />
            <span className={colors.textMuted}>×</span>
            <DimensionInput
              value={customHeight}
              onCommit={setCustomHeight}
              placeholder="Height"
              className={cn("w-20 px-2 py-1 rounded text-xs border", colors.panelBg, colors.panelBorder, colors.textMain)}
            />
            <span className={cn("text-xs", colors.textMuted)}>px</span>
          </div>
        )}
      </div>

      {/* Reference Subjects (Codex/Gemini/OpenArt): one list of drawers. Each tap
          cycles a chip: off -> person -> setting/prop (mountain) -> off. */}
      {(backend === 'codex' || backend === 'antigravity' || backend === 'openart' || backend === 'mage') && drawers.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>Reference Subjects</label>
            <button onClick={() => setShowSubjects(!showSubjects)} className={cn("p-1 rounded", colors.textMuted)}>
              <User className="w-3.5 h-3.5" />
            </button>
          </div>
          <AnimatePresence>
            {showSubjects && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <div className="flex gap-1.5 flex-wrap py-2">
                  {drawers.map(d => {
                    const role = refRole(d.slug, picks);
                    const asWords = role === 'person' && wordSubjects.includes(d.slug);
                    const chip = (
                      <RefPickChip
                        key={d.slug}
                        role={role}
                        onClick={() => cycleReference(d.slug)}
                        accent={colors.accent}
                        offClassName={cn(colors.panelBorder, colors.textMuted)}
                        className="px-2 py-1 rounded-full text-xs"
                      >
                        <span title={refRoleTitle(role, d.label)} className="flex items-center gap-1">
                          {d.emoji && <span>{d.emoji}</span>}
                          {d.label}
                          {d.refs.length > 0 && <span className="opacity-50">({d.refs.length})</span>}
                        </span>
                      </RefPickChip>
                    );
                    // Cast as a person with a description saved: a small "words" switch
                    // beside the chip. Off (photos) unless she taps it.
                    if (role !== 'person' || !d.description) return chip;
                    return (
                      <span key={d.slug} className="flex items-center gap-1">
                        {chip}
                        <button
                          type="button"
                          onClick={() => toggleWords(d.slug)}
                          aria-pressed={asWords}
                          title={asWords ? `${d.label}: sent as their description. Tap for photos.` : `${d.label}: sent as photos. Tap to send their description instead.`}
                          className={cn('rounded-full border px-2 py-1 text-[11px]', asWords ? 'font-semibold' : cn(colors.panelBorder, colors.textMuted))}
                          style={asWords ? { borderColor: colors.accent, color: colors.accent, backgroundColor: `color-mix(in srgb, ${colors.accent} 14%, transparent)` } : undefined}
                        >
                          words
                        </button>
                      </span>
                    );
                  })}
                  <label
                    className={cn('flex cursor-pointer items-center gap-1 rounded-full border border-dashed px-2 py-1 text-xs', settingUpload ? 'font-semibold' : cn(colors.panelBorder, colors.textMuted))}
                    style={settingUpload ? { borderColor: colors.accent, color: colors.accent } : undefined}
                    title="A picture of the place or a prop, just for this render"
                  >
                    {settingUpload ? <Mountain className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                    {settingUpload ? settingUpload.name : 'Setting picture'}
                    <input type="file" accept="image/*" className="sr-only"
                      onChange={(event) => { const f = event.target.files?.[0]; if (f) void uploadSettingPicture(f); event.target.value = ''; }} />
                  </label>
                </div>
                <p className={cn('pb-1 text-[11px]', colors.textMuted)}>Tap once for a person, again for the setting or a prop, again to take it out.</p>
              </motion.div>
            )}
          </AnimatePresence>
          {(selectedSubjects.length > 0 || hasSetting) && !showSubjects && (
            <div className="flex gap-1 flex-wrap">
              {[...selectedSubjects, ...selectedSettings].map(slug => {
                const d = drawers.find(x => x.slug === slug);
                const setting = selectedSettings.includes(slug);
                return d ? (
                  <button
                    key={slug}
                    onClick={() => removeReference(slug)}
                    className={cn("px-2 py-0.5 rounded-full text-xs flex items-center gap-1", setting && 'border border-dashed')}
                    style={setting ? { borderColor: colors.accent, color: colors.accent } : { backgroundColor: colors.accent + '20', color: colors.accent }}
                    title={`Remove ${d.label}${setting ? ' (setting)' : ''}`}
                  >
                    {setting && <Mountain className="w-3 h-3" />}
                    {d.label}
                    <X className="w-3 h-3" />
                  </button>
                ) : null;
              })}
              {settingUpload && (
                <button
                  onClick={() => setSettingUpload(null)}
                  className="px-2 py-0.5 rounded-full text-xs flex items-center gap-1 border border-dashed"
                  style={{ borderColor: colors.accent, color: colors.accent }}
                  title="Remove the setting picture"
                >
                  <Mountain className="w-3 h-3" />
                  {settingUpload.name}
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          {settingUpload && showSubjects && (
            <button type="button" onClick={() => setSettingUpload(null)} className={cn('mt-1 text-[11px] underline', colors.textMuted)}>Remove the setting picture</button>
          )}
          {hasSetting && <p className={cn('mt-1 text-[11px]', colors.textMuted)}>Sent as the setting the scene happens in, not as a person.</p>}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className={cn('text-xs font-medium uppercase tracking-wide', colors.textMuted)}>One-off references</label>
          <span className={cn('text-[10px]', colors.textMuted)}>{oneOffRefs.length}/4</span>
        </div>
        <label className={cn('flex cursor-pointer items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs', colors.panelBorder, colors.textMain, oneOffRefs.length >= 4 && 'pointer-events-none opacity-50')}>
          <Plus className="h-3.5 w-3.5" /> Add images
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={oneOffRefs.length >= 4}
            onChange={(event) => {
              addOneOffRefs(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
        </label>
        {oneOffRefs.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {oneOffRefs.map((reference) => (
              <button key={reference.token} onClick={() => setOneOffRefs(oneOffRefs.filter((item) => item.token !== reference.token))} className={cn('flex items-center gap-1 rounded-full border px-2 py-1 text-xs', colors.panelBorder, colors.textMain)}>
                {reference.name}<X className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Prompt with Style */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className={cn("text-xs font-medium uppercase tracking-wide", colors.textMuted)}>Prompt</label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGame((v) => !v)}
              aria-pressed={showGame}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors", showGame ? "" : cn(colors.panelBorder, colors.textMuted))}
              style={showGame ? { borderColor: colors.accent, color: colors.accent } : undefined}
              title="Prompt game: a few words in, three prompts out"
            >
              <Dices className="w-3 h-3" />
            </button>
            <button
              onClick={handleEnhance}
              disabled={!prompt.trim() || enhancing}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors disabled:opacity-50", colors.panelBorder, colors.textMuted)}
              title="Enhance prompt with AI"
            >
              {enhancing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
            </button>
            <button
              onClick={() => setShowStylePicker(!showStylePicker)}
              className={cn("flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors", selectedStyle ? "border-current" : cn(colors.panelBorder, colors.textMuted))}
              style={selectedStyle ? { borderColor: colors.accent, color: colors.accent } : undefined}
            >
              <Palette className="w-3 h-3" />
              {picked?.name || 'Look'}
            </button>
          </div>
        </div>
        {showGame && (
          <PromptGamePanel
            colors={colors}
            accentText={ACCENT_TEXT_COLOR_BY_THEME[themeMode]}
            lookId={selectedStyle || undefined}
            codexModel={backend === 'codex' ? codexModel : undefined}
            onUse={(p) => { setPrompt(p); setShowGame(false); }}
            onClose={() => setShowGame(false)}
          />
        )}
        <AnimatePresence>
          {showStylePicker && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden mb-2">
              <div className="space-y-2 py-2">
                {favorites.length > 0 && (
                  <div>
                    <div className={cn('mb-1 text-[10px] font-semibold uppercase tracking-[0.14em]', colors.textMuted)}>Favorites</div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {favorites.map((l) => (
                        <LookTile key={l.id} look={l} selected={selectedStyle === l.id} accent={colors.accent} colors={colors} onPick={() => pick(l.id)} />
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div className={cn('mb-1 text-[10px] font-semibold uppercase tracking-[0.14em]', colors.textMuted)}>All looks</div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    <LookTile look={null} selected={!selectedStyle} accent={colors.accent} colors={colors} onPick={() => pick('')} />
                    {looks.map((l) => (
                      <LookTile key={l.id} look={l} selected={selectedStyle === l.id} accent={colors.accent} colors={colors} onPick={() => pick(l.id)} />
                    ))}
                    {onNewLook && (
                      <button type="button" onClick={() => { setShowStylePicker(false); onNewLook(); }}
                        className={cn('flex w-16 shrink-0 flex-col items-center gap-1 text-[11px] leading-tight', colors.textMuted)}>
                        <span className={cn('flex h-14 w-14 items-center justify-center rounded-xl border-2 border-dashed', colors.panelBorder)}>
                          <Plus className="h-4 w-4" />
                        </span>
                        <span>New look</span>
                      </button>
                    )}
                  </div>
                </div>
                {picked && picked.imageUrls?.length > 0 && (
                  <p className={cn('text-[11px]', colors.textMuted)}>{picked.name} sends its {picked.imageUrls.length} style picture{picked.imageUrls.length === 1 ? '' : 's'} along with its recipe.</p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <textarea
          id="bytelight-studio-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe what you want to create..."
          rows={3}
          className={cn("w-full px-3 py-2 rounded-lg border text-sm resize-none", colors.panelBg, colors.panelBorder, colors.textMain, "placeholder:opacity-50 focus:outline-none focus:ring-2")}
          style={{ '--tw-ring-color': colors.accent } as CSSProperties}
        />
      </div>

      {/* Generate */}
      <button
        onClick={() => handleGenerate(clip ?? undefined)}
        disabled={!prompt.trim() || holdClip}
        className={cn("w-full py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2")}
        style={{ backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] }}
      >
        {generating ? <><Loader2 className="w-4 h-4 animate-spin" />Queue another</> : <><Sparkles className="w-4 h-4" />{animating ? 'Animate' : media === 'video' && backend === 'openart' ? 'Make the clip' : 'Generate'}</>}
      </button>
      {backend === 'openart' && (mode || needsPicture) && (
        <p className={cn('-mt-2 text-center text-[11px]', colors.textMuted)}>
          {needsPicture
            ? `${pickedModel?.name} needs a picture to start from: pick a reference subject or add one.`
            : askingPrice ? 'Checking the price…'
              : refused ? refused
              : cost === null ? 'OpenArt gave no price for these settings.'
                : `Costs ${cost.toLocaleString()} ✦${refCount > 0 && !mode?.mode.startsWith('text2') ? ' with references' : ''}${affordable === false ? ' · not enough credits' : balance !== null ? ` · you'll have ${(balance - cost).toLocaleString()} left` : ''}`}
        </p>
      )}
      <PromptPreview colors={colors} request={previewRequest} disabled={!prompt.trim()} />
      {refNote && <p className="-mt-1 text-center text-[11px]" style={{ color: '#f5c96a' }}>{refNote}</p>}
      {notice && <p className={cn('text-center text-[11px]', colors.textMuted)}>{notice}</p>}

      {error && <div className="text-sm text-center py-2 px-3 rounded-lg" style={{ color: '#ff6b6b' }}>{error}</div>}

      <AnimatePresence>
        {showModelSheet && (
          <OpenArtModelSheet
            colors={colors}
            catalog={catalog}
            loading={openart.loading}
            favorites={openart.favorites}
            toggleFavorite={openart.toggleFavorite}
            selected={pickedKey}
            initialMedia={media}
            onPick={(m, id) => setOpenartModel(`${m}:${id}`)}
            onClose={() => setShowModelSheet(false)}
            onRefresh={() => { void openart.reload(true); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
