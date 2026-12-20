// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Sound's landing page: one glass card per workspace, two to a row, with
// Library wide along the bottom. Each card opens its workspace. The header
// a workspace shows above its tools lives here too, so both use one set of
// icons and names.

import type { ReactNode } from 'react';
import { ChevronLeft, Clapperboard, Images, Mic, Music2, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { SOUND_WORKSPACES, type SoundWorkspace } from './sound';

export const WORKSPACE_ICON: Record<SoundWorkspace, (cls: string) => ReactNode> = {
  music: (cls) => <Music2 className={cls} />,
  voices: (cls) => <Mic className={cls} />,
  effects: (cls) => <Sparkles className={cls} />,
  video: (cls) => <Clapperboard className={cls} />,
  library: (cls) => <Images className={cls} />,
};

export function SoundLanding({ colors, topSlot, onOpen }: {
  colors: ThemeColors;
  topSlot: ReactNode;
  onOpen: (view: SoundWorkspace) => void;
}) {
  return (
    <div className="bytelight-app-body min-h-0 flex-1 overflow-y-auto p-4">
      {topSlot}
      <div className="grid grid-cols-2 gap-3">
        {SOUND_WORKSPACES.map((w) => {
          const wide = w.view === 'library';
          return (
            <button key={w.view} type="button" onClick={() => onOpen(w.view)}
              className={cn('flex rounded-3xl border p-4 text-left shadow-lg backdrop-blur-md transition-transform active:scale-[0.98]',
                colors.panelBg, colors.panelBorder, wide ? 'col-span-2 items-center gap-3' : 'min-h-[8.5rem] flex-col justify-between gap-3')}
              style={{ backgroundImage: `linear-gradient(150deg, color-mix(in srgb, ${colors.accent} 16%, transparent), transparent 70%)` }}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
                {WORKSPACE_ICON[w.view]('h-5 w-5')}
              </span>
              <span className="min-w-0">
                <span className={cn('block text-sm font-semibold', colors.textMain)}>{w.name}</span>
                <span className={cn('mt-0.5 block text-[11px] leading-snug', colors.textMuted)}>{w.line}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The row under the Visual | Sound switch inside a workspace: back to the
 *  cards, then the workspace's icon, name and line. */
export function WorkspaceTitle({ colors, view, onBack }: {
  colors: ThemeColors;
  view: SoundWorkspace;
  onBack: () => void;
}) {
  const w = SOUND_WORKSPACES.find((x) => x.view === view)!;
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onBack} aria-label="Back to Sound"
        className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border', colors.panelBorder, colors.textMain)}>
        <ChevronLeft className="h-5 w-5" />
      </button>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
        {WORKSPACE_ICON[view]('h-4 w-4')}
      </span>
      <span className="min-w-0">
        <span className={cn('block text-sm font-semibold', colors.textMain)}>{w.name}</span>
        <span className={cn('block truncate text-[11px]', colors.textMuted)}>{w.line}</span>
      </span>
    </div>
  );
}
