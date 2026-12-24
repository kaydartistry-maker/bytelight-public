// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The Doubles & Dice timer's alarm for when she isn't looking: a phone
 * notification at 0:00 that buzzes even with the phone locked or another app
 * open. The local-notifications plugin is already in the APK. On screen the
 * timer buzzes by itself, so the alarm is only set while the dice screen is
 * hidden or closed, and taken down when she comes back. Android may deliver it
 * a little late while the phone sleeps: an exact alarm needs a permission the
 * APK doesn't ask for. Outside the Android app this all does nothing.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const CHANNEL = 'doubles-timer';
const native = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

/** A steady notification number for a round, so setting it again replaces it. */
export function alarmId(roundId: string): number {
  let h = 2166136261;
  for (let i = 0; i < roundId.length; i += 1) { h ^= roundId.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 2_000_000_000) + 1;
}

// One call at a time, in the order asked, so a cancel never overtakes a set.
let queue: Promise<unknown> = Promise.resolve();
const later = (step: () => Promise<unknown>) => { queue = queue.then(step).catch(() => undefined); };

let channel: Promise<unknown> | null = null;
const ensureChannel = () => {
  channel ??= LocalNotifications.createChannel({
    id: CHANNEL, name: 'Doubles & Dice timer', description: 'Buzzes when a round\'s timer runs out',
    importance: 4, vibration: true, visibility: 1,
  }).catch(() => undefined);
  return channel;
};

/** Ask once, while she's looking, whether the app may show the alarm. */
export function askForTimerAlarm(): void {
  if (!native()) return;
  later(async () => {
    const { display } = await LocalNotifications.checkPermissions();
    if (display === 'prompt' || display === 'prompt-with-rationale') await LocalNotifications.requestPermissions();
  });
}

export function setTimerAlarm(roundId: string, at: number, round: number): void {
  if (!native()) return;
  const id = alarmId(roundId);
  later(async () => {
    await LocalNotifications.cancel({ notifications: [{ id }] });
    if (at <= Date.now() + 1000) return;
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== 'granted') return;
    await ensureChannel();
    await LocalNotifications.schedule({ notifications: [{
      id, channelId: CHANNEL,
      title: 'Doubles & Dice',
      body: `Round ${round} is done. Come roll the d20.`,
      schedule: { at: new Date(at), allowWhileIdle: true },
    }] });
  });
}

export function clearTimerAlarm(roundId: string): void {
  if (!native()) return;
  const id = alarmId(roundId);
  later(() => LocalNotifications.cancel({ notifications: [{ id }] }));
}
