// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Modified by ByteLight.
import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Gamepad2, Anchor, Spade, Dices } from 'lucide-react';
import { AppShell } from './AppShell';
import { ThemeConfig, contrastTextColor } from '../lib/theme';
import { cn } from '../lib/utils';
import { useBackHandler } from '../lib/use-back-handler';
import { BattleshipGame } from './games/BattleshipGame';
import { CardRoom } from './games/CardRoom';
import { DoublesDice } from './games/DoublesDice';

interface GamesAppProps {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

// --- MAIN APP COMPONENT ---
export function GamesApp({ onClose, themeConfig, themeMode }: GamesAppProps) {
  const colors = themeConfig[themeMode];
  const [activeGame, setActiveGame] = useState<'menu' | 'battleship' | 'cards' | 'doubles'>('menu');

  const extractColor = (twClass: string) => {
    if (twClass.startsWith('#')) return twClass;
    
    // A custom theme and every palette name their colors as CSS variables,
    // bare (var(--pal-primary)) or inside a Tailwind class
    // (bg-[var(--pal-surface)]). Read the live value: the games mix and pastel
    // these, and a palette class that fell through to the white fallback below
    // is what turned every game white when the palettes came in.
    const varMatch = twClass.match(/var\((--[A-Za-z0-9-]+)\)/);
    if (varMatch) {
      const val = getComputedStyle(document.documentElement).getPropertyValue(varMatch[1]).trim();
      if (val) return val;
      return `var(${varMatch[1]})`;
    }
    
    const match = twClass.match(/\[(#[0-9A-Fa-f]{6})\]/);
    if (match) return match[1];
    
    // Fallbacks for standard tailwind colors used in monochrome
    if (twClass.includes('white')) return '#ffffff';
    if (twClass.includes('black')) return '#000000';
    if (twClass.includes('gray-100')) return '#f3f4f6';
    if (twClass.includes('gray-400')) return '#9ca3af';
    if (twClass.includes('gray-500')) return '#6b7280';
    if (twClass.includes('gray-900')) return '#111827';
    
    return '#ffffff'; // default fallback
  };

  const toPastel = (hex: string) => {
    if (!hex.startsWith('#')) return hex;
    const r = parseInt(hex.substring(1, 3), 16) || 0;
    const g = parseInt(hex.substring(3, 5), 16) || 0;
    const b = parseInt(hex.substring(5, 7), 16) || 0;
    
    const rNorm = r / 255;
    const gNorm = g / 255;
    const bNorm = b / 255;
    const max = Math.max(rNorm, gNorm, bNorm);
    const min = Math.min(rNorm, gNorm, bNorm);
    let h = 0, s = 0, l = (max + min) / 2;
    
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rNorm: h = (gNorm - bNorm) / d + (gNorm < bNorm ? 6 : 0); break;
        case gNorm: h = (bNorm - rNorm) / d + 2; break;
        case bNorm: h = (rNorm - gNorm) / d + 4; break;
      }
      h /= 6;
    }
    
    // Keep the accent legible without repainting it. The old floors (0.75 dark,
    // 0.65 light) lightened every accent past its own identity — an orange came
    // out peach across the whole arcade. Floor only what would actually be
    // unreadable against the surface, and leave anything already legible alone.
    if (themeMode === 'dark') {
      if (s > 0.1) {
        s = Math.max(s, 0.85); // high saturation
      }
      l = Math.max(l, 0.5); // only lift accents too dark to read on black
    } else {
      if (s > 0.1) {
        s = Math.min(s, 0.8);
      }
      l = Math.min(Math.max(l, 0.35), 0.6); // keep it off white, not washed toward it
    }
    
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };
    
    let rNew, gNew, bNew;
    if (s === 0) {
      rNew = gNew = bNew = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      rNew = hue2rgb(p, q, h + 1/3);
      gNew = hue2rgb(p, q, h);
      bNew = hue2rgb(p, q, h - 1/3);
    }
    
    const toHex = (x: number) => {
      const hexStr = Math.round(x * 255).toString(16);
      return hexStr.length === 1 ? '0' + hexStr : hexStr;
    };
    
    return `#${toHex(rNew)}${toHex(gNew)}${toHex(bNew)}`;
  };

  const fleetAccent = extractColor(colors.accent);
  // One accent for every game card, halfway between the theme's own color and
  // the old pastel: on a dark palette the pastel was harsh on the eyes and the
  // raw color dim. The Fleet Room and Card Room keep their own colors
  // inside; only their cards on this menu take the shared one.
  const mixHex = (a: string, b: string, t: number) => {
    const pa = /^#([0-9a-f]{6})$/i.exec(a.trim()), pb = /^#([0-9a-f]{6})$/i.exec(b.trim());
    if (!pa || !pb) return b;
    const ca = [0, 2, 4].map((i) => parseInt(pa[1].slice(i, i + 2), 16));
    const cb = [0, 2, 4].map((i) => parseInt(pb[1].slice(i, i + 2), 16));
    return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  const gameAccent = mixHex(fleetAccent, toPastel(fleetAccent), 0.5);
  const rawColors = {
    pageBg: extractColor(colors.pageBg),
    panelBg: extractColor(colors.panelBg),
    panelBorder: extractColor(colors.panelBorder),
    textMain: extractColor(colors.textMain),
    textMuted: extractColor(colors.textMuted),
    userBubbleBg: extractColor(colors.userBubbleBg),
    userBubbleText: extractColor(colors.userBubbleText),
    compBubbleBg: extractColor(colors.compBubbleBg),
    compBubbleText: extractColor(colors.compBubbleText),
    accent: gameAccent,
    accentText: contrastTextColor(gameAccent),
  };
  const fleetColors = {
    ...rawColors,
    accent: fleetAccent,
    accentText: 'var(--bytelight-on-accent)',
  };

  const getGameTitle = () => {
    switch (activeGame) {
      case 'battleship': return 'The Fleet Room';
      case 'cards': return 'The Card Room';
      case 'doubles': return 'Doubles & Dice';
      default: return 'Games';
    }
  };

  // Back button goes "one level out": from a game back to the menu, from
  // the menu out of the app — same behaviour as the hand-rolled header
  // had, just plumbed into AppShell's onClose.
  // Coming back from a game landed the user wherever the last scroll left this
  // container — bottom of a chat meant bottom of the games list. The menu is a
  // place you arrive at, so it starts at the top.
  const menuScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeGame === 'menu') menuScrollRef.current?.scrollTo({ top: 0 });
  }, [activeGame]);

  const handleBack = () => (activeGame === 'menu' ? onClose() : setActiveGame('menu'));
  // The phone's back gesture goes to this menu from inside a game, the same
  // place the header's arrow goes, rather than out to the app drawer.
  useBackHandler(activeGame !== 'menu', () => setActiveGame('menu'));

  return (
    <AppShell
      title={getGameTitle()}
      icon={Gamepad2}
      onClose={handleBack}
      themeConfig={themeConfig}
      themeMode={themeMode}
      // A flex column with no padding, so the content below has a real height:
      // the Card Room's h-full and its table talk were sizing off nothing and
      // pushed the talk box below the screen.
      bodyClassName="p-0 overflow-hidden flex flex-col"
    >
      {/* Content */}
      <div className="relative min-h-0 flex-1 overflow-y-auto scrollbar-hide">
        <AnimatePresence mode="wait">
          {activeGame === 'menu' && (
            <motion.div
              key="menu"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="h-full p-4 flex flex-col gap-4"
            >
              <div ref={menuScrollRef} className="grid grid-cols-1 auto-rows-max gap-4 overflow-y-auto pb-20 scrollbar-hide">
                <button
                  onClick={() => setActiveGame('battleship')}
                  className={cn(
                    "relative overflow-hidden rounded-3xl border p-6 text-left shadow-[0_16px_40px_rgba(0,0,0,.22)] transition-all hover:scale-[1.02] active:scale-95",
                    colors.panelBg, colors.panelBorder
                  )}
                >
                  <div className="relative flex items-center gap-4">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${gameAccent} 16%, var(--bytelight-surface))`,
                        borderColor: `color-mix(in srgb, ${gameAccent} 30%, var(--custom-panelBorder, var(--bytelight-border)))`,
                        color: gameAccent,
                      }}
                    >
                      <Anchor size={24} />
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-[.24em] opacity-60">House waters</div>
                      <h3 className="mt-1 font-serif text-xl" style={{ color: gameAccent }}>The Fleet Room</h3>
                      <p className="mt-1 text-xs" style={{ color: 'var(--bytelight-text)' }}>Sealed boards, saved battles, permanent trash talk.</p>
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => setActiveGame('cards')}
                  className={cn(
                    "relative overflow-hidden rounded-3xl border p-6 text-left shadow-[0_16px_40px_rgba(0,0,0,.22)] transition-all hover:scale-[1.02] active:scale-95",
                    colors.panelBg, colors.panelBorder
                  )}
                >
                  <div className="relative flex items-center gap-4">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${gameAccent} 16%, var(--bytelight-surface))`,
                        borderColor: `color-mix(in srgb, ${gameAccent} 30%, var(--custom-panelBorder, var(--bytelight-border)))`,
                        color: gameAccent,
                      }}
                    >
                      <Spade size={24} />
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-[.24em] opacity-60">House deck</div>
                      <h3 className="mt-1 font-serif text-xl" style={{ color: gameAccent }}>The Card Room</h3>
                      <p className="mt-1 text-xs" style={{ color: 'var(--bytelight-text)' }}>Fifty-two cards. Four seats. One table.</p>
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => setActiveGame('doubles')}
                  className={cn(
                    "relative overflow-hidden rounded-3xl border p-6 text-left shadow-[0_16px_40px_rgba(0,0,0,.22)] transition-all hover:scale-[1.02] active:scale-95",
                    colors.panelBg, colors.panelBorder
                  )}
                >
                  <div className="relative flex items-center gap-4">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${gameAccent} 16%, var(--bytelight-surface))`,
                        borderColor: `color-mix(in srgb, ${gameAccent} 30%, var(--custom-panelBorder, var(--bytelight-border)))`,
                        color: gameAccent,
                      }}
                    >
                      <Dices size={24} />
                    </div>
                    <div>
                      <div className="text-[9px] font-semibold uppercase tracking-[.24em] opacity-60">Body doubling</div>
                      <h3 className="mt-1 font-serif text-xl" style={{ color: gameAccent }}>Doubles &amp; Dice</h3>
                      <p className="mt-1 text-xs" style={{ color: 'var(--bytelight-text)' }}>Do the thing. Roll the d20. Live with it.</p>
                    </div>
                  </div>
                </button>
              </div>
            </motion.div>
          )}

          {activeGame === 'battleship' && (
            <motion.div
              key="battleship"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <BattleshipGame colors={colors} rawColors={fleetColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'cards' && (
            <motion.div
              key="cards"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <CardRoom colors={colors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'doubles' && (
            <motion.div
              key="doubles"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <DoublesDice colors={colors} accent={gameAccent} accentText={contrastTextColor(gameAccent)} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}
