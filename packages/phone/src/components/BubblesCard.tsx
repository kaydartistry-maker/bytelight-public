// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Bubbles card in Settings → The Look (F30): faces, names and edges.
// Each switch starts as the chat has always looked. The words name no
// companion and no color, because whoever runs the house brings their own.
import React from "react";
import type { AppTheme } from "../types";
import type { ThemeColors } from "../lib/theme";
import { cn } from "../lib/utils";
import { bubbleLookOf } from "../lib/bubble-look";
import { flipSwitch, type BubbleSwitch } from "../lib/bubble-chrome";
import { Toggle } from "./Toggle";

export const BUBBLE_SWITCHES: { key: BubbleSwitch; label: string; hint: string }[] = [
  { key: "faces", label: "Faces", hint: "Each companion's face beside their bubbles, and yours beside yours." },
  { key: "names", label: "Names", hint: "Each companion's name over their bubbles, in their own color." },
  { key: "edges", label: "Edges", hint: "A companion's bubble outlined in their own color instead of the theme's." },
];

interface Props {
  theme: AppTheme;
  onThemeChange: (patch: Partial<AppTheme>) => void;
  colors: ThemeColors;
}

export function BubblesCard({ theme, onThemeChange, colors }: Props) {
  const look = bubbleLookOf(theme);
  return (
    <section className={cn("space-y-3 p-4 rounded-2xl border backdrop-blur-md", colors.panelBg, colors.panelBorder)}>
      <h3 className={cn("micro-label", colors.accentText)}>Bubbles</h3>
      <p className={cn("text-[11px]", colors.textMuted)}>
        Colors come from each companion's own color in the house, fitted to read on this theme.
      </p>
      {BUBBLE_SWITCHES.map((sw) => (
        <div key={sw.key} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className={cn("text-[12px] font-semibold", colors.textMain)}>{sw.label}</div>
            <div className={cn("text-[11px]", colors.textMuted)}>{sw.hint}</div>
          </div>
          <Toggle
            on={look[sw.key]}
            onClick={() => onThemeChange(flipSwitch(look, sw.key) as Partial<AppTheme>)}
            colors={colors}
            ariaLabel={sw.label}
          />
        </div>
      ))}
    </section>
  );
}
