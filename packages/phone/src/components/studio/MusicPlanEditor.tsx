// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// ElevenLabs Music's free section preview, shown under the prompt box. Each
// section's style words, and for a song its lines, can be rewritten in place;
// Make then follows the plan until it's cleared.

import { useEffect, useState } from 'react';
import { ListMusic, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { linesToText, sectionLength, stylesToText, textToLines, textToStyles, type MusicPlan } from './sound';

export function MusicPlanEditor({ colors, plan, withLines, onChange, onClear }: {
  colors: ThemeColors;
  plan: MusicPlan;
  /** Song shows the sung lines; Instrumental has none. */
  withLines: boolean;
  onChange: (plan: MusicPlan) => void;
  onClear: () => void;
}) {
  const total = plan.sections.reduce((t, s) => t + s.duration_ms, 0);
  const editSection = (i: number, patch: Partial<MusicPlan['sections'][number]>) =>
    onChange({ ...plan, sections: plan.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const field = cn('w-full rounded-lg border bg-transparent px-2 py-1.5 text-xs focus:outline-none focus:ring-2', colors.panelBorder, colors.textMain);
  const ring = { '--tw-ring-color': colors.accent } as React.CSSProperties;

  return (
    <div className={cn('mt-2 rounded-2xl border p-2.5', colors.panelBorder)}
      style={{ background: `color-mix(in srgb, ${colors.accent} 8%, transparent)` }}>
      <div className="mb-2 flex items-center gap-2">
        <ListMusic className="h-4 w-4" style={{ color: colors.accent }} />
        <span className={cn('flex-1 text-xs font-semibold', colors.textMain)}>
          {plan.sections.length} sections · {sectionLength(total)}
        </span>
        <button type="button" onClick={onClear} className={cn('flex items-center gap-1 rounded-full px-2 py-1 text-[11px]', colors.textMuted)}>
          <X className="h-3.5 w-3.5" /> Clear
        </button>
      </div>
      <div className="space-y-2">
        {plan.sections.map((s, i) => (
          <div key={i} className={cn('space-y-1.5 rounded-xl border p-2', colors.panelBg, colors.panelBorder)}>
            <div className="flex items-baseline justify-between">
              <span className={cn('text-xs font-semibold', colors.textMain)}>{s.section_name}</span>
              <span className={cn('text-[10px]', colors.textMuted)}>{sectionLength(s.duration_ms)}</span>
            </div>
            <ListField value={s.positive_local_styles} toText={stylesToText} toList={textToStyles}
              onChange={(positive_local_styles) => editSection(i, { positive_local_styles })}
              label={`${s.section_name} style words`} placeholder="Style words, separated by commas" className={field} style={ring} />
            {withLines && (
              <ListField multiline value={s.lines} toText={linesToText} toList={textToLines}
                onChange={(lines) => editSection(i, { lines })}
                label={`${s.section_name} lines`} placeholder="Lines to sing, one per line (empty for none)" className={cn(field, 'resize-none')} style={ring} />
            )}
          </div>
        ))}
      </div>
      <p className={cn('mt-2 text-[11px]', colors.textMuted)}>Make follows this plan. Clear it to make from your words instead.</p>
    </div>
  );
}

/** Holds the typed text as typed, so a trailing comma or a new empty line
 *  survives while she types, and hands the plan the cleaned list. */
function ListField({ value, toText, toList, onChange, label, placeholder, className, style, multiline }: {
  value: string[];
  toText: (list: string[]) => string;
  toList: (text: string) => string[];
  onChange: (list: string[]) => void;
  label: string;
  placeholder: string;
  className: string;
  style: React.CSSProperties;
  multiline?: boolean;
}) {
  const [raw, setRaw] = useState(() => toText(value));
  useEffect(() => {
    if (toText(toList(raw)) !== toText(value)) setRaw(toText(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (text: string) => { setRaw(text); onChange(toList(text)); };
  return multiline
    ? <textarea value={raw} rows={Math.max(2, raw.split('\n').length)} aria-label={label} placeholder={placeholder}
        onChange={(e) => change(e.target.value)} className={className} style={style} />
    : <input value={raw} aria-label={label} placeholder={placeholder}
        onChange={(e) => change(e.target.value)} className={className} style={style} />;
}
