// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Android app's push switch, on and off for real (F26).
//
// On: listen first, then register; the token goes to the house and is kept on
// the phone so Off can name it. Off: tell the house to forget this phone's
// token, and unregister, which deletes the token at Firebase, so nothing more
// reaches this phone even if the house could not be told. Switching on again
// replaces our listeners instead of stacking another pair each time.
//
// The plugin and the network are passed in, so this has no Capacitor import
// and can be tested on its own.

export interface ListenerHandle { remove(): Promise<void> | void }
export interface PushPlugin {
  addListener(event: 'registration', cb: (token: { value: string }) => void): Promise<ListenerHandle>;
  addListener(event: 'registrationError', cb: (err: { error: string }) => void): Promise<ListenerHandle>;
  register(): Promise<void>;
  unregister(): Promise<void>;
}
export type HousePost = (path: '/api/push/subscribe' | '/api/push/unsubscribe', body: Record<string, unknown>) => Promise<{ ok: boolean }>;
export type TokenStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const FCM_TOKEN_KEY = 'bytelight.fcm-token';

let handles: ListenerHandle[] = [];

async function dropOurListeners(): Promise<void> {
  const old = handles;
  handles = [];
  for (const h of old) { try { await h.remove(); } catch { /* already gone */ } }
}

export async function turnOnNativePush(opts: {
  plugin: PushPlugin;
  post: HousePost;
  store: TokenStore | undefined;
  deviceLabel: string;
  onRefused: () => void;
  /** Told once the house has the token, or why it hasn't. */
  onSettled?: (problem: string | null) => void;
}): Promise<void> {
  const { plugin, post, store, deviceLabel, onRefused, onSettled } = opts;
  await dropOurListeners();
  // LISTENERS FIRST, THEN register(): on a phone that already holds a token
  // the "registration" event fires at once, before anything listens if
  // register() goes first.
  handles.push(await plugin.addListener('registration', async (token) => {
    let before: string | null = null;
    try { before = store?.getItem(FCM_TOKEN_KEY) ?? null; store?.setItem(FCM_TOKEN_KEY, token.value); } catch { /* storage off */ }
    try {
      const res = await post('/api/push/subscribe', { deviceToken: token.value, deviceLabel });
      if (!res.ok) { onRefused(); onSettled?.('The house would not sign this phone up.'); return; }
      onSettled?.(null);
    } catch (e) {
      console.error('[Bytelight] Failed to register push token:', e);
      onSettled?.("The house didn't answer.");
      return;
    }
    // Firebase gave this phone a new token: the old one goes, so nothing rings twice.
    if (before && before !== token.value) {
      try { await post('/api/push/unsubscribe', { deviceToken: before }); } catch { /* dead tokens drop out on the next send */ }
    }
  }));
  handles.push(await plugin.addListener('registrationError', (error) => {
    console.error('Push Registration Error: ' + error.error);
    onSettled?.(`Google wouldn't sign this phone up: ${error.error}`);
  }));
  await plugin.register();
}

/** What refreshing needs from the plugin on top of the rest. */
export interface PushPermission { checkPermissions(): Promise<{ receive: string }> }

/**
 * Each time the app opens. Firebase may change a phone's token whenever it
 * likes, and the house throws away one that stopped working; the switch still
 * reads On and nothing arrives. So while it is On, the phone signs itself up
 * again, quietly: it never asks for a permission here. Answers whether it did.
 */
export async function refreshNativePush(opts: {
  on: boolean;
  plugin: PushPlugin & PushPermission;
  post: HousePost;
  store: TokenStore | undefined;
  deviceLabel: string;
}): Promise<boolean> {
  if (!opts.on) return false;
  try {
    if ((await opts.plugin.checkPermissions()).receive !== 'granted') return false;
    await turnOnNativePush({ ...opts, onRefused: () => console.warn('[Bytelight] The house would not sign this phone up for push.') });
    return true;
  } catch (e) {
    console.warn('[Bytelight] Push sign-up not refreshed:', e);
    return false;
  }
}

/** This phone's token: the one kept at turn-on, or (for a phone switched on
 *  before tokens were kept) asked of Firebase, waiting at most `waitMs`. */
async function currentToken(plugin: PushPlugin, store: TokenStore | undefined, waitMs: number): Promise<string | null> {
  try { const kept = store?.getItem(FCM_TOKEN_KEY); if (kept) return kept; } catch { /* storage off */ }
  let found: (t: string | null) => void = () => {};
  const answer = new Promise<string | null>((resolve) => { found = resolve; });
  const handle = await plugin.addListener('registration', (t) => found(t.value));
  const timer = setTimeout(() => found(null), waitMs);
  try {
    plugin.register().catch(() => found(null));
    return await answer;
  } finally {
    clearTimeout(timer);
    try { await handle.remove(); } catch { /* gone */ }
  }
}

export async function turnOffNativePush(opts: {
  plugin: PushPlugin;
  post: HousePost;
  store: TokenStore | undefined;
  waitMs?: number;
}): Promise<void> {
  const { plugin, post, store, waitMs = 5000 } = opts;
  await dropOurListeners();
  const token = await currentToken(plugin, store, waitMs);
  if (token) {
    try { await post('/api/push/unsubscribe', { deviceToken: token }); } catch { /* unregister below still stops delivery */ }
  }
  try { await plugin.unregister(); } catch (e) { console.error('[Bytelight] Push unregister failed:', e); }
  try { store?.removeItem(FCM_TOKEN_KEY); } catch { /* storage off */ }
}

/** Test seam: forget the listener handles between tests. */
export function __resetNativePushForTests(): void { handles = []; }
