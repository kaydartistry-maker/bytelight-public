// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * A real buzz from the phone. Inside the Android app it goes through the
 * Haptics plugin the APK already carries, because the web's own vibrate is
 * ignored on some phones (the Doubles timer never buzzed on one). In a
 * browser it falls back to the web's vibrate. Every failure is silent.
 */
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

const native = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };
const webVibrate = (pattern: number | number[]) => { try { navigator.vibrate?.(pattern); } catch { /* no motor here */ } };

/** 'land': one small knock, the die settling. 'timer': two long pulses, time's up. */
export function buzz(kind: 'land' | 'timer'): void {
  if (!native()) { webVibrate(kind === 'land' ? 40 : [200, 100, 200]); return; }
  if (kind === 'land') {
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => webVibrate(40));
    return;
  }
  void Haptics.vibrate({ duration: 200 })
    .then(() => { window.setTimeout(() => { void Haptics.vibrate({ duration: 200 }).catch(() => undefined); }, 300); })
    .catch(() => webVibrate([200, 100, 200]));
}
