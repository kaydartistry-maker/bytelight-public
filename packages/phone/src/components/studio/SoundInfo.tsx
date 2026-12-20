// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The info button beside each tool pill, the sheet it opens, and Effects'
// two provider cards with their Compare sheet. Compare only explains: it
// never runs both providers.

import { Info } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import { SoundSheet } from './SoundSheet';
import { infoLines, TOOL_INFO, type InfoKey, type ToolInfo } from './sound-info';

export function InfoButton({ colors, label, onClick }: { colors: ThemeColors; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`About ${label}`} title={`About ${label}`}
      className={cn('flex h-7 w-7 items-center justify-center rounded-full', colors.textMuted)}>
      <Info className="h-4 w-4" />
    </button>
  );
}

function InfoBody({ colors, info }: { colors: ThemeColors; info: ToolInfo }) {
  return (
    <dl className="space-y-3">
      {infoLines(info).map(([label, text]) => (
        <div key={label}>
          <dt className={cn('text-[10px] font-semibold uppercase tracking-[0.14em]', colors.textMuted)}>{label}</dt>
          <dd className={cn('mt-0.5 text-sm leading-snug', colors.textMain)}>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SoundInfoSheet({ colors, which, onClose }: { colors: ThemeColors; which: InfoKey; onClose: () => void }) {
  const info = TOOL_INFO[which];
  return (
    <SoundSheet colors={colors} title={info.name} hint={`Runs on ${info.provider}`} onClose={onClose}>
      <InfoBody colors={colors} info={info} />
    </SoundSheet>
  );
}

/** Two providers side by side, for the job the workspace does. */
export function CompareSheet({ colors, pair, onClose }: { colors: ThemeColors; pair: [InfoKey, InfoKey]; onClose: () => void }) {
  return (
    <SoundSheet colors={colors} title="OpenArt or ElevenLabs" hint="What each one does here. Nothing runs from here." onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        {pair.map((k) => (
          <div key={k} className={cn('rounded-2xl border p-3', colors.panelBorder)}>
            <p className={cn('mb-2 text-sm font-semibold', colors.textMain)}>{TOOL_INFO[k].provider}</p>
            <InfoBody colors={colors} info={TOOL_INFO[k]} />
          </div>
        ))}
      </div>
    </SoundSheet>
  );
}

type ProviderCard = { engine: 'openart' | 'elevenlabs'; name: string; best: string; facts: string };

/** The two cards for each job two providers both do. */
export const PROVIDER_CARDS: Record<'effects' | 'music', ProviderCard[]> = {
  effects: [
    { engine: 'openart', name: 'OpenArt', best: 'Longer ambience', facts: 'Up to 3 min · 1 to 3 takes · exact quote' },
    { engine: 'elevenlabs', name: 'ElevenLabs', best: 'Short effects and loops', facts: 'Up to 30 s · loops · estimate' },
  ],
  music: [
    { engine: 'openart', name: 'OpenArt', best: 'Several takes to pick from', facts: 'Up to 6 min · 1 to 3 takes · exact quote' },
    { engine: 'elevenlabs', name: 'ElevenLabs', best: 'Long pieces, set by section', facts: 'Up to 10 min · free section preview · estimate' },
  ],
};

/** A workspace's two providers. Tapping one picks it. */
export function ProviderCards({ colors, job, engine, onPick, onCompare }: {
  colors: ThemeColors;
  job: 'effects' | 'music';
  engine: 'openart' | 'elevenlabs';
  onPick: (engine: 'openart' | 'elevenlabs') => void;
  onCompare: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Provider">
        {PROVIDER_CARDS[job].map((c) => {
          const on = c.engine === engine;
          return (
            <button key={c.engine} type="button" role="radio" aria-checked={on} onClick={() => onPick(c.engine)}
              className={cn('rounded-2xl border-2 p-3 text-left transition-colors', colors.panelBg, on ? '' : colors.panelBorder)}
              style={on ? { borderColor: colors.accent, background: `color-mix(in srgb, ${colors.accent} 12%, transparent)` } : undefined}>
              <span className={cn('block text-sm font-semibold', colors.textMain)}>{c.name}</span>
              <span className={cn('block text-[11px] font-medium', colors.textMain)}>{c.best}</span>
              <span className={cn('mt-1 block text-[10px] leading-snug', colors.textMuted)}>{c.facts}</span>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onCompare} className={cn('text-[11px] font-medium underline', colors.textMuted)}>Compare</button>
    </div>
  );
}
