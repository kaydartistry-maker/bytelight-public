// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Window clips by time of day (migration 079). The phone's own local hour picks
// one of four slots; that slot's clip plays, else the "any time" backup
// (window_url), else the photo. This is pure: it reads no clock. The card asks
// for the hour once, when it opens, and never again.

export type WindowSlot = 'morning' | 'afternoon' | 'evening' | 'latenight';

export type WindowClipFields = {
  window_url?: string | null;
  window_morning_url?: string | null;
  window_afternoon_url?: string | null;
  window_evening_url?: string | null;
  window_latenight_url?: string | null;
  /** A sound for each clip (083). */
  window_sound_url?: string | null;
  window_morning_sound_url?: string | null;
  window_afternoon_sound_url?: string | null;
  window_evening_sound_url?: string | null;
  window_latenight_sound_url?: string | null;
};

export type WindowClipKey = 'window_url' | 'window_morning_url' | 'window_afternoon_url' | 'window_evening_url' | 'window_latenight_url';
export type WindowSoundKey = 'window_sound_url' | 'window_morning_sound_url' | 'window_afternoon_sound_url' | 'window_evening_sound_url' | 'window_latenight_sound_url';

/** Each clip column and the sound column that goes with it. */
export const WINDOW_SOUND_FOR: Record<WindowClipKey, WindowSoundKey> = {
  window_url: 'window_sound_url',
  window_morning_url: 'window_morning_sound_url',
  window_afternoon_url: 'window_afternoon_sound_url',
  window_evening_url: 'window_evening_sound_url',
  window_latenight_url: 'window_latenight_sound_url',
};

/** The four slots in day order, with the column each one lives in. */
export const WINDOW_SLOTS: ReadonlyArray<{ slot: WindowSlot; key: WindowClipKey; label: string; hours: string }> = [
  { slot: 'morning', key: 'window_morning_url', label: 'Morning', hours: '5:00–11:59' },
  { slot: 'afternoon', key: 'window_afternoon_url', label: 'Afternoon', hours: '12:00–16:59' },
  { slot: 'evening', key: 'window_evening_url', label: 'Evening', hours: '17:00–22:59' },
  { slot: 'latenight', key: 'window_latenight_url', label: 'Late night', hours: '23:00–4:59' },
];

/** Morning 5–11, afternoon 12–16, evening 17–22, late night 23–4. */
export function slotForHour(hour: number): WindowSlot {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 23) return 'evening';
  return 'latenight';
}

/** That slot's clip, then the backup, then nothing (the photo shows). */
export function pickWindowClip(row: WindowClipFields | null | undefined, hour: number): string | null {
  if (!row) return null;
  const key = WINDOW_SLOTS.find((s) => s.slot === slotForHour(hour))!.key;
  return row[key] || row.window_url || null;
}

/** The sound for the clip that plays: that clip's own sound, else the
 *  any-time sound. Nothing when no clip plays. Pure, like pickWindowClip. */
export function pickWindowSound(row: WindowClipFields | null | undefined, hour: number): string | null {
  if (!row || !pickWindowClip(row, hour)) return null;
  const key = WINDOW_SLOTS.find((s) => s.slot === slotForHour(hour))!.key;
  const playing: WindowClipKey = row[key] ? key : 'window_url';
  return row[WINDOW_SOUND_FOR[playing]] || row.window_sound_url || null;
}
