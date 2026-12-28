// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Settings > Apps in your house: one switch each. Saved the moment it's
// tapped, on the house, so it isn't part of Apply or Discard.
import React, { useState } from 'react';
import { HOUSE_WORDS, canTurnOff, fillWords } from '@bytelight/shared';
import { APPS } from '../lib/apps';
import { setHouseApp, useHouseApps } from '../lib/house-apps';
import type { ThemeColors } from '../lib/theme';
import { cn } from '../lib/utils';
import { Toggle } from './Toggle';

const LISTED = APPS.filter((a) => canTurnOff(a.id)).sort((a, b) => a.name.localeCompare(b.name));

export function AppSwitches({ colors }: { colors: ThemeColors }) {
  const W = HOUSE_WORDS.switches;
  const { off } = useHouseApps();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const flip = async (id: string, on: boolean) => {
    setBusy(id); setFailed(false);
    if (!(await setHouseApp(id, on))) setFailed(true);
    setBusy(null);
  };
  return (
    <section className={cn('space-y-3 rounded-2xl border p-4 backdrop-blur-md', colors.panelBg, colors.panelBorder)}>
      <p className={cn('text-[13px] leading-relaxed', colors.textMuted)}>{W.lead}</p>
      {failed && <p role="alert" className="text-[13px] text-red-400">{HOUSE_WORDS.couldNotSave}</p>}
      <div className="flex flex-col">
        {LISTED.map((app) => {
          const on = !off.includes(app.id);
          return (
            <div key={app.id} className={cn('flex min-h-12 items-center gap-3 border-t py-2 first:border-t-0', colors.panelBorder)}>
              <app.icon size={18} className={colors.textMuted} aria-hidden />
              <span className={cn('min-w-0 flex-1 text-[15px]', colors.textMain)}>{app.name}</span>
              <Toggle on={on} onClick={() => void flip(app.id, !on)} disabled={busy !== null} colors={colors} ariaLabel={fillWords(W.label, { name: app.name })} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
