// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The slide-up sheet the Sound composer folds its tools into (settings,
// lyrics, voices, videos). Same shape as Create's OpenArt model sheet, and
// portalled to the body for the same reason: the frosted panel would trap it.

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';

export function SoundSheet({ colors, title, hint, onClose, children }: {
  colors: ThemeColors;
  title: string;
  hint?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] flex items-end bg-black/60">
      <div className="absolute inset-0" onClick={onClose} />
      <motion.div initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }}
        className={cn('relative flex max-h-[85vh] w-full flex-col rounded-t-3xl border p-4 pb-[calc(var(--sab)+1rem)] backdrop-blur-xl', colors.panelBg, colors.panelBorder)}>
        <div className={cn('mx-auto mb-3 h-1 w-10 rounded-full opacity-40', colors.textMuted)} style={{ background: 'currentColor' }} />
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className={cn('text-base font-semibold', colors.textMain)}>{title}</h2>
            {hint && <p className={cn('text-[11px]', colors.textMuted)}>{hint}</p>}
          </div>
          <button type="button" onClick={onClose} className={cn('rounded-full p-2', colors.textMuted)} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/** One row of the Settings sheet: a name on the left, its control on the right or below. */
export function SheetRow({ colors, label, value, children }: {
  colors: ThemeColors;
  label: string;
  value?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('border-b py-3 last:border-b-0', colors.panelBorder)}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className={cn('text-sm font-medium', colors.textMain)}>{label}</span>
        {value && <span className={cn('text-xs font-semibold', colors.textMuted)}>{value}</span>}
      </div>
      {children}
    </div>
  );
}
