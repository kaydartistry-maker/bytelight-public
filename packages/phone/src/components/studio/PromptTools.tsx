// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Two small helpers under Create's prompt box.
//
// The prompt game: she throws in a few words, gets three different
// comma-style prompts back, and taps one into the prompt box. It reads her
// picked look for flavor and never changes it. It makes no picture.
//
// Preview: exactly what Generate would send right now (the final words, the
// look, who goes as photos and who as words, the engine), without sending it
// or spending anything.
import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { apiFetch } from '../../bytelight';
import type { ThemeColors } from '../../lib/theme';

type Colors = Pick<ThemeColors, 'panelBg' | 'panelBorder' | 'textMain' | 'textMuted' | 'accent'>;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as T;
}

export function PromptGamePanel({ colors, accentText, lookId, codexModel, onUse, onClose }: {
  colors: Colors;
  /** Text color that reads on the accent. */
  accentText: string;
  lookId?: string;
  codexModel?: string;
  onUse: (prompt: string) => void;
  onClose: () => void;
}) {
  const [words, setWords] = useState('');
  const [prompts, setPrompts] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const deal = async () => {
    if (!words.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const d = await postJson<{ prompts: string[] }>('/api/studio/prompt-game', { words, lookId: lookId || undefined, codexModel: codexModel || undefined });
      setPrompts(d.prompts);
    } catch (e) { setError(e instanceof Error ? e.message : 'The prompt game stumbled. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className={cn('mb-2 space-y-2 rounded-xl border p-3', colors.panelBg, colors.panelBorder)}>
      <div className="flex items-center justify-between">
        <span className={cn('text-xs font-semibold', colors.textMain)}>Prompt game</span>
        <button type="button" onClick={onClose} aria-label="Close the prompt game" className={colors.textMuted}><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="flex gap-2">
        <input
          value={words}
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void deal(); }}
          maxLength={4000}
          placeholder="celadon, lunaria, tarnished silver"
          aria-label="Your words"
          className={cn('min-w-0 flex-1 rounded-lg border bg-transparent px-2 py-1.5 text-xs', colors.panelBorder, colors.textMain)}
        />
        <button
          type="button"
          onClick={() => void deal()}
          disabled={!words.trim() || busy}
          className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          style={{ backgroundColor: colors.accent, color: accentText }}
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          {prompts.length ? 'Again' : 'Make three'}
        </button>
      </div>
      {error && <p className="text-[11px]" style={{ color: '#ff6b6b' }}>{error}</p>}
      {prompts.map((p, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onUse(p)}
          className={cn('block w-full rounded-lg border px-2 py-1.5 text-left text-xs', colors.panelBorder, colors.textMain)}
          title="Use this one"
        >
          {p}
        </button>
      ))}
      {prompts.length > 0 && <p className={cn('text-[11px]', colors.textMuted)}>Tap one to put it in your prompt.</p>}
    </div>
  );
}

interface PreviewResult {
  prompt: string;
  look: { name: string; pictures: number } | null;
  photos: string[];
  words: string[];
  engine: string;
  model: string | null;
  note: string | null;
}

export function PromptPreview({ colors, request, disabled }: {
  colors: Colors;
  /** What Generate would send, as Create holds it right now. */
  request: () => Record<string, unknown>;
  disabled?: boolean;
}) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { setResult(await postJson<PreviewResult>('/api/studio/preview', request())); }
    catch (e) { setResult(null); setError(e instanceof Error ? e.message : 'Could not build the preview.'); }
    finally { setBusy(false); }
  };

  const row = (label: string, value: string) => (
    <div className="flex gap-2 text-[11px]">
      <span className={cn('w-14 shrink-0', colors.textMuted)}>{label}</span>
      <span className={colors.textMain}>{value}</span>
    </div>
  );

  return (
    <div className="-mt-2 space-y-2">
      <div className="flex justify-center">
        <button type="button" onClick={() => void open()} disabled={disabled || busy}
          className={cn('flex items-center gap-1 text-[11px] underline underline-offset-2 disabled:opacity-40', colors.textMuted)}>
          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
          preview what gets sent
        </button>
      </div>
      {error && <p className="text-center text-[11px]" style={{ color: '#ff6b6b' }}>{error}</p>}
      {result && (
        <div className={cn('space-y-2 rounded-xl border p-3', colors.panelBg, colors.panelBorder)}>
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-semibold', colors.textMain)}>What gets sent</span>
            <button type="button" onClick={() => setResult(null)} aria-label="Close the preview" className={colors.textMuted}><X className="h-3.5 w-3.5" /></button>
          </div>
          <p className={cn('whitespace-pre-wrap rounded-lg border p-2 text-[11px]', colors.panelBorder, colors.textMain)}>{result.prompt}</p>
          {row('Look', result.look ? `${result.look.name}${result.look.pictures ? ` · ${result.look.pictures} style picture${result.look.pictures === 1 ? '' : 's'}` : ''}` : 'none')}
          {row('Photos', result.photos.length ? result.photos.join(', ') : 'nobody')}
          {result.words.length > 0 && row('Words', result.words.join(', '))}
          {row('Engine', result.model ? `${result.engine} · ${result.model}` : result.engine)}
          {result.note && <p className="text-[11px]" style={{ color: '#f5c96a' }}>{result.note}</p>}
          <p className={cn('text-[11px]', colors.textMuted)}>Nothing was made or spent. Props and one-off pictures still go along; they aren't listed here.</p>
        </div>
      )}
    </div>
  );
}
