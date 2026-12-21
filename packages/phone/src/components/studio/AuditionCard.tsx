// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Audition: one card on Sound's landing while the idea tiles still lack their
// samples. It shows OpenArt's own free quote for the missing ones; nothing is
// made until she taps Make samples and then confirms the total. Once every
// sample is made, the card goes away and the tiles carry a play button.

import { useEffect, useRef, useState } from 'react';
import { Headphones, Loader2 } from 'lucide-react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { auditionLine, type AuditionQuote } from './sound';

interface AuditionStatus {
  samples: Record<string, string>;
  missing: string[];
  run: { status: 'idle' | 'running' | 'done' | 'failed'; made: number; total: number; error?: string };
}

export function AuditionCard({ colors }: { colors: ThemeColors }) {
  const [status, setStatus] = useState<AuditionStatus | null>(null);
  const [quote, setQuote] = useState<AuditionQuote | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const timer = useRef<number | null>(null);

  const load = async () => {
    try {
      const r = await apiFetch('/api/studio/sound/audition');
      if (!r.ok) return;
      const d = (await r.json()) as AuditionStatus;
      setStatus(d);
      if (d.run.status === 'running') timer.current = window.setTimeout(() => void load(), 3000);
    } catch { /* the card just stays hidden */ }
  };

  const getQuote = async () => {
    try {
      const r = await apiFetch('/api/studio/sound/audition/quote', { method: 'POST' });
      const d = await r.json();
      if (r.ok) setQuote(d as AuditionQuote);
      else setNote(typeof d.error === 'string' ? d.error : 'Could not get the price from OpenArt.');
    } catch { setNote('Could not get the price from OpenArt.'); }
  };

  useEffect(() => { void load(); return () => { if (timer.current) window.clearTimeout(timer.current); }; }, []);
  const missing = status?.missing.length ?? 0;
  const running = status?.run.status === 'running';
  useEffect(() => { if (missing && !running && !quote) void getQuote(); }, [missing, running]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!status || (!missing && !running)) return null;

  const make = async () => {
    if (!quote) return;
    setBusy(true); setNote('');
    try {
      const r = await apiFetch('/api/studio/sound/audition/make', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true, credits: quote.credits }),
      });
      const d = await r.json();
      if (r.status === 409 && d.quote) {
        setQuote(d.quote as AuditionQuote);
        setNote('OpenArt changed the price. Check the new total and confirm again.');
      } else if (!r.ok) {
        setNote(typeof d.error === 'string' ? d.error : 'Could not start the samples.');
      } else {
        setConfirming(false);
        void load();
      }
    } catch { setNote('Could not start the samples.'); }
    setBusy(false);
  };

  const failed = status.run.status === 'failed';
  return (
    <section className={cn('mb-3 rounded-3xl border p-4 shadow-lg backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
          {running ? <Loader2 className="h-5 w-5 animate-spin" /> : <Headphones className="h-5 w-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm font-semibold', colors.textMain)}>Hear the idea tiles</span>
          <span className={cn('mt-0.5 block text-[11px] leading-snug', colors.textMuted)}>
            {running
              ? `Making samples ${status.run.made + 1} of ${status.run.total}`
              : `A short sample under each Effects and Instrumental tile. ${quote ? auditionLine(quote) : 'Getting the price from OpenArt…'}`}
          </span>
        </span>
      </div>
      {failed && <p className={cn('mt-2 text-[11px]', colors.textMuted)}>The last run stopped after {status.run.made} of {status.run.total}. The ones made are kept.</p>}
      {note && <p className={cn('mt-2 text-[11px]', colors.textMuted)}>{note}</p>}
      {!running && quote && !quote.issues.length && (
        confirming ? (
          <div className="mt-3 space-y-2">
            <p className={cn('text-xs font-medium', colors.textMain)}>Make {quote.count} sample{quote.count === 1 ? '' : 's'} for {quote.credits.toLocaleString()} credits?</p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void make()}
                className="flex-1 rounded-full px-3 py-2 text-xs font-semibold disabled:opacity-60"
                style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
                {busy ? 'Starting…' : `Yes, make ${quote.count}`}
              </button>
              <button type="button" onClick={() => setConfirming(false)}
                className={cn('flex-1 rounded-full border px-3 py-2 text-xs font-medium', colors.panelBorder, colors.textMain)}>Not now</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}
            className="mt-3 w-full rounded-full px-3 py-2 text-xs font-semibold"
            style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>Make samples</button>
        )
      )}
    </section>
  );
}
