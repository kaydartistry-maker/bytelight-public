// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Sound's workspace row: Music, Voices, Effects, Video, Lab and Library, one tap
// each, always under the Visual | Sound switch. (Pass 2 had a landing page of
// cards here; Kay wanted to land straight in a workspace instead.)

import type { ReactNode } from 'react';
import { Clapperboard, FlaskConical, Images, Mic, Music2, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { SOUND_WORKSPACES, type SoundWorkspace } from './sound';

export const WORKSPACE_ICON: Record<SoundWorkspace, (cls: string) => ReactNode> = {
  music: (cls) => <Music2 className={cls} />,
  voices: (cls) => <Mic className={cls} />,
  effects: (cls) => <Sparkles className={cls} />,
  video: (cls) => <Clapperboard className={cls} />,
  lab: (cls) => <FlaskConical className={cls} />,
  library: (cls) => <Images className={cls} />,
};

/** The row of workspaces under the Visual | Sound switch: always on screen,
 *  icon over name, so Sound opens straight into a workspace and switching is
 *  one tap. */
export function SoundWorkspaceTabs({ colors, value, onChange }: {
  colors: ThemeColors;
  value: SoundWorkspace;
  onChange: (next: SoundWorkspace) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-1" role="tablist" aria-label="Sound workspaces">
      {SOUND_WORKSPACES.map((w) => {
        const on = value === w.view;
        return (
          <button key={w.view} type="button" role="tab" aria-selected={on} onClick={() => onChange(w.view)}
            className={cn('flex min-w-0 flex-col items-center gap-0.5 rounded-xl border px-0.5 py-1.5 text-[10px] font-medium leading-tight transition-colors',
              colors.panelBorder, !on && cn(colors.panelBg, colors.textMain))}
            style={on ? { background: colors.accent, color: 'var(--bytelight-on-accent)', borderColor: colors.accent } : undefined}>
            {WORKSPACE_ICON[w.view]('h-4 w-4')}
            <span className="w-full truncate text-center">{w.tab}</span>
          </button>
        );
      })}
    </div>
  );
}
