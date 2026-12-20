// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The tool pills across the top of a Sound workspace. The pill that's on is
// filled with the accent; the rest are outlined. Room is left after each
// pill for its info button.

import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { SoundToolKey } from './sound';

export function SoundToolPills({ colors, tools, active, onPick, after }: {
  colors: ThemeColors;
  tools: Array<{ key: SoundToolKey; label: string }>;
  active: SoundToolKey;
  onPick: (key: SoundToolKey) => void;
  /** Drawn after each pill (its info button). */
  after?: (key: SoundToolKey) => ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Tools">
      {tools.map((t) => {
        const on = t.key === active;
        return (
          <span key={t.key} className="flex items-center gap-0.5">
            <button type="button" role="tab" aria-selected={on} onClick={() => onPick(t.key)}
              className={cn('rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors', on ? '' : cn(colors.panelBorder, colors.panelBg, colors.textMain))}
              style={on ? { background: colors.accent, borderColor: colors.accent, color: 'var(--bytelight-on-accent)' } : undefined}>
              {t.label}
            </button>
            {after?.(t.key)}
          </span>
        );
      })}
    </div>
  );
}
