// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Face transplant and Smash & Mash, on the Spellbook's drop screen beside
// "Cast it". The dropped picture is Image 1.
//
// Face transplant: tap up to three faces, from her drawers or a one-off
// upload, in the order she wants them. With two or more she writes who goes
// where. An optional box takes extra changes. The picture keeps its own art,
// pose, makeup and background; only the faces change.
// Smash & Mash: pick a second picture; the two are blended into one new one.
// Neither wears a look. Every result lands in the Gallery.
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Plus, X } from 'lucide-react';
import { apiFetch } from '../../../bytelight';
import { cn } from '../../../lib/utils';
import type { ThemeColors } from '../../../lib/theme';

export type TransformMode = 'face-transplant' | 'smash';
const MAX_FACES = 3;

type Face = { kind: 'drawer'; slug: string; label: string } | { kind: 'upload'; file: File; url: string };

export function SpellbookTransform({ mode, base, drawers, colors, accentStyle }: {
  mode: TransformMode;
  /** The dropped picture: Image 1. */
  base: File;
  drawers: Array<{ slug: string; label: string; refs?: unknown[] }>;
  colors: ThemeColors;
  accentStyle: React.CSSProperties;
}) {
  const [faces, setFaces] = useState<Face[]>([]);
  const [second, setSecond] = useState<{ file: File; url: string } | null>(null);
  const [assignments, setAssignments] = useState('');
  const [extra, setExtra] = useState('');
  const [stage, setStage] = useState<'idle' | 'sending' | 'drawing' | 'done' | 'failed'>('idle');
  const [error, setError] = useState('');
  const [resultUrl, setResultUrl] = useState('');
  const faceInput = useRef<HTMLInputElement>(null);
  const secondInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const busy = stage === 'sending' || stage === 'drawing';
  const full = faces.length >= MAX_FACES;
  const needsLine = mode === 'face-transplant' && faces.length > 1;
  const ready = mode === 'smash' ? Boolean(second) : faces.length > 0 && (!needsLine || assignments.trim().length > 0);

  const toggleDrawer = (d: { slug: string; label: string }) => {
    setFaces((cur) => cur.some((f) => f.kind === 'drawer' && f.slug === d.slug)
      ? cur.filter((f) => !(f.kind === 'drawer' && f.slug === d.slug))
      : cur.length >= MAX_FACES ? cur : [...cur, { kind: 'drawer', slug: d.slug, label: d.label }]);
  };
  const addUpload = (file: File | undefined) => {
    if (!file || full) return;
    setFaces((cur) => [...cur, { kind: 'upload', file, url: URL.createObjectURL(file) }]);
  };
  const removeFace = (i: number) => setFaces((cur) => cur.filter((_, j) => j !== i));
  const faceName = (f: Face, i: number) => (f.kind === 'drawer' ? f.label : `one-off ${faces.slice(0, i + 1).filter((x) => x.kind === 'upload').length}`);

  const watch = async (jobId: string) => {
    setStage('drawing');
    for (;;) {
      await new Promise((r) => setTimeout(r, 3000));
      if (!alive.current) return;
      const r = await apiFetch(`/api/studio/jobs/${encodeURIComponent(jobId)}`).catch(() => null);
      if (!r?.ok) { setStage('failed'); setError('Lost track of it. It will still land in the Gallery.'); return; }
      const j = await r.json();
      if (j.status === 'completed') { setResultUrl(j.url); setStage('done'); return; }
      if (j.status === 'failed') { setStage('failed'); setError(j.error || 'It did not come out. Try again.'); return; }
    }
  };

  const go = async () => {
    if (!ready || busy) return;
    setStage('sending'); setError(''); setResultUrl('');
    const fd = new FormData();
    fd.append('kind', mode);
    fd.append('base', base, base.name);
    if (mode === 'smash' && second) {
      fd.append('second', second.file, second.file.name);
    } else {
      // The one-off face files go as 'faces'; the order of every face (drawer
      // or one-off, by its place among the files) goes as 'facesOrder'.
      const picks: Array<{ drawer: string } | { upload: number }> = [];
      let n = 0;
      for (const f of faces) {
        if (f.kind === 'drawer') picks.push({ drawer: f.slug });
        else { fd.append('faces', f.file, f.file.name); picks.push({ upload: n++ }); }
      }
      fd.append('facesOrder', JSON.stringify(picks));
      if (assignments.trim()) fd.append('assignments', assignments.trim());
      if (extra.trim()) fd.append('extraChanges', extra.trim());
    }
    try {
      const r = await apiFetch('/api/studio/spellbook/transform', { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.jobId) throw new Error(d.error || `HTTP ${r.status}`);
      void watch(d.jobId);
    } catch (e) {
      setStage('failed');
      setError(e instanceof Error ? e.message : 'It did not start. Try again.');
    }
  };

  const label = cn('mb-2 block text-[11px] font-semibold uppercase tracking-[0.14em]', colors.textMuted);
  const chip = (on: boolean) => cn('shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm disabled:opacity-40', on ? 'font-semibold' : cn(colors.panelBorder, colors.textMain));
  const chipStyle = (on: boolean) => (on ? { borderColor: colors.accent, color: colors.accent, backgroundColor: `color-mix(in srgb, ${colors.accent} 14%, transparent)` } : undefined);
  const field = cn('w-full rounded-xl border bg-transparent px-3 py-2 text-sm outline-none', colors.panelBorder, colors.textMain);

  return (
    <div className="space-y-4">
      {mode === 'face-transplant' ? (
        <>
          <div>
            <span className={label}>Whose face{faces.length ? ` · ${faces.length}/${MAX_FACES}` : ''}</span>
            <div className="flex flex-wrap gap-1.5">
              {drawers.filter((d) => (d.refs?.length ?? 0) > 0).map((d) => {
                const at = faces.findIndex((f) => f.kind === 'drawer' && f.slug === d.slug);
                const on = at >= 0;
                return (
                  <button key={d.slug} type="button" disabled={busy || (!on && full)} onClick={() => toggleDrawer(d)} className={chip(on)} style={chipStyle(on)}>
                    {d.label}{on && faces.length > 1 ? <sup className="ml-0.5">{at + 2}</sup> : null}
                  </button>
                );
              })}
              <button type="button" disabled={busy || full} onClick={() => faceInput.current?.click()} className={chip(false)}>
                <Plus className="inline h-3.5 w-3.5" /> One-off face
              </button>
              <input ref={faceInput} type="file" accept="image/*" className="hidden" onChange={(e) => { addUpload(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {faces.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {faces.map((f, i) => (
                  <span key={i} className={cn('flex items-center gap-1 rounded-lg border px-2 py-1 text-xs', colors.panelBorder, colors.textMain)}>
                    {f.kind === 'upload' && <img src={f.url} alt="" className="h-6 w-6 rounded object-cover" />}
                    Image {i + 2}: {faceName(f, i)}
                    <button type="button" disabled={busy} onClick={() => removeFace(i)} aria-label={`Take ${faceName(f, i)} out`}><X className="h-3 w-3" /></button>
                  </span>
                ))}
              </div>
            )}
            <p className={cn('mt-2 text-[11px]', colors.textMuted)}>Your picture stays exactly as it is: art, pose, makeup, hair, background. Only the face changes. No look.</p>
          </div>
          {needsLine && (
            <div>
              <span className={label}>Who goes where</span>
              <input value={assignments} onChange={(e) => setAssignments(e.target.value)} maxLength={1000} disabled={busy}
                placeholder={faces.map((f, i) => `${(faces.length === 2 ? ['left', 'right'] : ['left', 'middle', 'right'])[i]}: ${faceName(f, i)}`).join(', ')} className={field} />
            </div>
          )}
          <div>
            <span className={label}>Extra changes (optional)</span>
            <textarea value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={4000} rows={2} disabled={busy}
              placeholder="make her hair red, swap the background to a beach" className={cn(field, 'resize-y')} />
          </div>
        </>
      ) : (
        <div>
          <span className={label}>Second picture</span>
          <button type="button" disabled={busy} onClick={() => secondInput.current?.click()}
            className={cn('flex h-36 w-28 items-center justify-center overflow-hidden rounded-xl border border-dashed text-center text-xs', colors.panelBorder, colors.textMuted)}>
            {second ? <img src={second.url} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center gap-1 px-2"><ImagePlus className="h-5 w-5" />Tap to pick</span>}
          </button>
          <input ref={secondInput} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setSecond({ file: f, url: URL.createObjectURL(f) }); e.target.value = ''; }} />
          <p className={cn('mt-2 text-[11px]', colors.textMuted)}>The two are blended into one new picture: no collage, no side by side. No look.</p>
        </div>
      )}

      <button type="button" onClick={() => void go()} disabled={!ready || busy}
        className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold disabled:opacity-50" style={accentStyle}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {stage === 'sending' ? 'Sending…' : stage === 'drawing' ? 'Drawing…' : mode === 'smash' ? 'Smash them' : 'Transplant'}
      </button>
      {needsLine && !assignments.trim() && <p className={cn('-mt-2 text-center text-[11px]', colors.textMuted)}>Write who goes where first.</p>}
      {error && <p className="text-center text-sm" style={{ color: '#ff6b6b' }}>{error}</p>}
      {stage === 'done' && resultUrl && (
        <div className="space-y-2">
          <img src={resultUrl} alt="The result" className="w-full rounded-xl" />
          <p className={cn('text-center text-[11px]', colors.textMuted)}>Saved in the Gallery.</p>
        </div>
      )}
    </div>
  );
}
