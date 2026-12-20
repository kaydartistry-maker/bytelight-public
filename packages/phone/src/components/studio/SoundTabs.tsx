// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Sound side's six rooms, all on screen at once: one row of six, each an
// icon over its name, so Voices and Gallery never hide off the edge.

import type { ReactNode } from 'react';
import { Clapperboard, Images, ListMusic, Mic, Music2, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import type { SoundRoomTab } from './sound';

export const SOUND_TABS: Array<{ value: SoundRoomTab; label: string; icon: ReactNode }> = [
  { value: 'song', label: 'Song', icon: <Music2 className="h-4 w-4" /> },
  { value: 'music', label: 'Music', icon: <ListMusic className="h-4 w-4" /> },
  { value: 'effects', label: 'Effects', icon: <Sparkles className="h-4 w-4" /> },
  { value: 'video', label: 'Video', icon: <Clapperboard className="h-4 w-4" /> },
  { value: 'voices', label: 'Voices', icon: <Mic className="h-4 w-4" /> },
  { value: 'gallery', label: 'Gallery', icon: <Images className="h-4 w-4" /> },
];

export function SoundTabs({ colors, value, onChange }: {
  colors: ThemeColors;
  value: SoundRoomTab;
  onChange: (next: SoundRoomTab) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-1" role="tablist" aria-label="Sound rooms">
      {SOUND_TABS.map((tab) => {
        const on = value === tab.value;
        return (
          <button key={tab.value} type="button" role="tab" aria-selected={on} onClick={() => onChange(tab.value)}
            className={cn('flex min-w-0 flex-col items-center gap-0.5 rounded-xl border px-0.5 py-1.5 text-[10px] font-medium leading-tight transition-colors',
              colors.panelBorder, !on && cn(colors.panelBg, colors.textMain))}
            style={on ? { background: colors.accent, color: 'var(--bytelight-on-accent)', borderColor: colors.accent } : undefined}>
            {tab.icon}
            <span className="w-full truncate text-center">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
