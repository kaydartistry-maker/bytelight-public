// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Android app's own push switch, with the real plugin and the house wired in
// (lib/native-push.ts has the rules). Three doors use it: the Push
// Notifications switch, "Let us reach you" in Watch settings, and app open.
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { apiFetch } from './api';
import { refreshNativePush, turnOffNativePush, turnOnNativePush, type HousePost } from '../lib/native-push';

const post: HousePost = (path, body) => apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const store = () => (typeof localStorage === 'undefined' ? undefined : localStorage);
/** Google and the house both have to answer; past this the operator is told, and it may still land. */
const WAIT_MS = 15_000;

/** Asks if it must, signs this phone up, and answers once the house has it: null, or what went wrong. */
export async function connectPhonePush(): Promise<string | null> {
  try {
    let allowed = (await PushNotifications.checkPermissions()).receive;
    if (allowed !== 'granted') allowed = (await PushNotifications.requestPermissions()).receive;
    if (allowed !== 'granted') return 'Notifications are off for bytelight. Turn them on in Android settings, Apps, bytelight, then try again.';
    return await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => resolve("That's taking a while. Try again in a minute."), WAIT_MS);
      const settle = (problem: string | null) => { clearTimeout(timer); resolve(problem); };
      turnOnNativePush({ plugin: PushNotifications, post, store: store(), deviceLabel: Capacitor.getPlatform(), onRefused: () => {}, onSettled: settle })
        .catch((e) => settle(e instanceof Error ? e.message : String(e)));
    });
  } catch (e) {
    const said = e instanceof Error ? e.message : String(e);
    return said.includes('FirebaseApp is not initialized') ? 'This build of the app has no Firebase in it, so it cannot take pushes.' : said;
  }
}

export const disconnectPhonePush = () => turnOffNativePush({ plugin: PushNotifications, post, store: store() });

/** On app open, while the switch is on. */
export async function refreshPhonePush(on: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await refreshNativePush({ on, plugin: PushNotifications, post, store: store(), deviceLabel: Capacitor.getPlatform() });
}
