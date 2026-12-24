// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Use sound: what a finished Studio sound can become. Attach to Window is the
// first door: the sound goes onto one or more of a companion's Window clips
// and plays when she taps the speaker on his card. The house keeps its own
// copy, so the gallery can let go of the sound and the Window keeps it.
import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { normalizeCompanionRows } from '../../lib/companion-row';
import { WINDOW_SLOTS, type WindowClipFields } from '../../lib/window-slot';

type Row = Record<string, unknown> & WindowClipFields & { id: string; display_name?: string; name?: string };

const SLOTS: Array<{ slot: string; clip: keyof WindowClipFields; label: string }> = [
  { slot: 'any', clip: 'window_url', label: 'Any time (backup)' },
  ...WINDOW_SLOTS.map((s) => ({ slot: s.slot, clip: s.key, label: `${s.label} · ${s.hours}` })),
];

export function UseSoundSheet({ filename, accent, onClose }: { filename: string; accent: string; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [who, setWho] = useState<string>('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/companions')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = normalizeCompanionRows(data?.companions) as Row[];
        // Only companions with at least one Window clip can take a sound.
        const withWindows = list.filter((c) => SLOTS.some((s) => c[s.clip]));
        setRows(withWindows);
        if (withWindows[0]) setWho(withWindows[0].id);
      })
      .catch(() => setRows([]));
  }, []);

  const current = rows?.find((r) => r.id === who) ?? null;
  const clips = current ? SLOTS.filter((s) => current[s.clip]) : [];

  // A new companion starts with every one of his clips picked.
  useEffect(() => { setPicked(new Set(clips.map((s) => s.slot))); setDone(null); }, [who, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (slot: string) => setPicked((p) => {
    const next = new Set(p);
    if (next.has(slot)) next.delete(slot); else next.add(slot);
    return next;
  });

  const attach = async () => {
    if (!current || !picked.size) return;
    setBusy(true); setError(null);
    try {
      const r = await apiFetch(`/api/studio/gallery/${encodeURIComponent(filename)}/attach-window`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companion: current.id, slots: [...picked] }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error || 'Could not attach the sound.');
      setDone(`On ${current.display_name || current.name || current.id}'s Window. Tap the speaker on his card to hear it.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  return (
    <div className="absolute inset-0 z-50 flex items-end bg-black/60" onClick={onClose}>
      <div className="w-full space-y-4 rounded-t-2xl bg-neutral-900 p-4 pb-[calc(var(--sab)+1rem)] text-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Use sound · Attach to Window</p>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-1.5" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {rows === null && <p className="flex items-center gap-2 text-xs text-white/60"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the cards…</p>}
        {rows && rows.length === 0 && <p className="text-xs text-white/60">Nobody has a Window clip yet. Add one on his Companions page first.</p>}
        {rows && rows.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2">
              {rows.map((c) => (
                <button key={c.id} type="button" onClick={() => setWho(c.id)}
                  className="rounded-full border px-3 py-1.5 text-xs font-medium"
                  style={who === c.id ? { backgroundColor: accent, borderColor: accent, color: '#111' } : { borderColor: 'rgba(255,255,255,.2)' }}>
                  {String(c.display_name || c.name || c.id)}
                </button>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase tracking-wide text-white/50">Which of his clips</p>
              {clips.map((s) => {
                const on = picked.has(s.slot);
                const soundKey = s.clip === 'window_url' ? 'window_sound_url' : (s.clip.replace('_url', '_sound_url') as keyof WindowClipFields);
                const has = !!current?.[soundKey];
                return (
                  <button key={s.slot} type="button" onClick={() => toggle(s.slot)} aria-pressed={on}
                    className="flex w-full items-center justify-between rounded-xl border border-white/10 px-3 py-2 text-left text-sm">
                    <span>{s.label}{has ? <span className="ml-2 text-xs text-white/50">has a sound, this replaces it</span> : null}</span>
                    <span className="flex h-5 w-5 items-center justify-center rounded-md border border-white/30" style={on ? { backgroundColor: accent, borderColor: accent } : undefined}>
                      {on && <Check className="h-3.5 w-3.5 text-black" />}
                    </span>
                  </button>
                );
              })}
            </div>
            {error && <p className="text-xs text-red-300">{error}</p>}
            {done
              ? <p className="text-xs" style={{ color: accent }}>{done}</p>
              : (
                <button type="button" disabled={busy || !picked.size} onClick={() => void attach()}
                  className="w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-40" style={{ backgroundColor: accent, color: '#111' }}>
                  {busy ? 'Attaching…' : `Attach to ${picked.size} clip${picked.size === 1 ? '' : 's'}`}
                </button>
              )}
          </>
        )}
      </div>
    </div>
  );
}
