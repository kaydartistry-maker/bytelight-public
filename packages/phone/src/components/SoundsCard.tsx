// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Sounds, in Settings > You: the house's one switch, the button clicks and
// their twelve voices. Changes land the moment she taps; nothing to apply.
// Tapping a voice plays it once and makes it hers.
import React, { useEffect, useState } from "react";
import { cn } from "../lib/utils";
import type { ThemeColors } from "../lib/theme";
import { Toggle } from "./Toggle";
import {
  CLICK_STYLES,
  clickSoundsOn,
  clickStyle,
  houseSoundsOn,
  previewClick,
  setClickSounds,
  setClickStyle,
  setHouseSounds,
} from "../lib/house-sounds";

export function SoundsCard({ colors }: { colors: ThemeColors }) {
  const [all, setAll] = useState(houseSoundsOn);
  const [clicks, setClicks] = useState(clickSoundsOn);
  const [style, setStyle] = useState(clickStyle);

  // Anything else that flips these switches announces it; stay in step with it.
  useEffect(() => {
    const sync = () => {
      setAll(houseSoundsOn());
      setClicks(clickSoundsOn());
      setStyle(clickStyle());
    };
    window.addEventListener("bytelight:house-sounds", sync);
    return () => window.removeEventListener("bytelight:house-sounds", sync);
  }, []);

  return (
    <section className={cn("space-y-4 p-4 rounded-2xl border backdrop-blur-md", colors.panelBg, colors.panelBorder)}>
      <h3 className={cn("micro-label", colors.accentText)}>Sounds</h3>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className={cn("text-[12px] font-semibold", colors.textMain)}>House sounds</span>
          <p className={cn("text-[11px]", colors.textMuted)}>Every sound the house makes. Off silences all of them.</p>
        </div>
        <Toggle on={all} onClick={() => setHouseSounds(!all)} colors={colors} ariaLabel="House sounds" />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className={cn("text-[12px] font-semibold", colors.textMain)}>Button clicks</span>
          <p className={cn("text-[11px]", colors.textMuted)}>
            {all ? "A small sound when you press a button." : "Turn house sounds on first."}
          </p>
        </div>
        <Toggle on={clicks} disabled={!all} onClick={() => setClickSounds(!clicks)} colors={colors} ariaLabel="Button clicks" />
      </div>

      {all && clicks && (
        <div className="space-y-2" role="radiogroup" aria-label="Click sound">
          <p className={cn("text-[11px]", colors.textMuted)}>Tap one to hear it. The one you tap is the one you keep.</p>
          {CLICK_STYLES.map((s) => {
            const mine = style === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={mine}
                data-own-sound=""
                onClick={() => {
                  setClickStyle(s.id);
                  previewClick(s.id);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors",
                  colors.panelBorder,
                )}
                style={mine ? { background: colors.accent, borderColor: colors.accent } : undefined}
              >
                <span className="min-w-0">
                  <span className={cn("block text-[12px] font-semibold", mine ? "text-white" : colors.textMain)}>{s.name}</span>
                  <span className={cn("block text-[11px]", mine ? "text-white/80" : colors.textMuted)}>{s.plain}</span>
                </span>
                <span className={cn("shrink-0 text-[11px] font-semibold", mine ? "text-white" : colors.accentText)}>
                  {mine ? "yours" : "▸ hear"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
