// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FCM_TOKEN_KEY, refreshNativePush, turnOffNativePush, turnOnNativePush, __resetNativePushForTests, type PushPlugin } from './native-push';

/** A pretend Capacitor plugin: a phone that already holds token `tok`. */
function phone(tok: string | null = 'tok-1') {
  const listeners: Array<{ event: string; cb: (x: any) => void }> = [];
  const calls: string[] = [];
  const plugin: PushPlugin = {
    async addListener(event: any, cb: any) {
      const l = { event, cb };
      listeners.push(l);
      return { remove: () => { listeners.splice(listeners.indexOf(l), 1); } };
    },
    async register() {
      calls.push('register');
      if (tok) for (const l of [...listeners]) if (l.event === 'registration') l.cb({ value: tok });
    },
    async unregister() { calls.push('unregister'); },
  };
  return { plugin, listeners, calls };
}
function storage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
}
function house() {
  const posts: Array<{ path: string; body: any }> = [];
  return { posts, post: async (path: any, body: any) => { posts.push({ path, body }); return { ok: true }; } };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => __resetNativePushForTests());

test('on: the token reaches the house and is kept on the phone', async () => {
  const p = phone(); const s = storage(); const h = house();
  await turnOnNativePush({ plugin: p.plugin, post: h.post, store: s, deviceLabel: 'android', onRefused: () => {} });
  await flush();
  assert.deepEqual(h.posts, [{ path: '/api/push/subscribe', body: { deviceToken: 'tok-1', deviceLabel: 'android' } }]);
  assert.equal(s.m.get(FCM_TOKEN_KEY), 'tok-1');
});

test('off: the house forgets the phone and Firebase drops its token', async () => {
  const p = phone(); const s = storage(); const h = house();
  await turnOnNativePush({ plugin: p.plugin, post: h.post, store: s, deviceLabel: 'android', onRefused: () => {} });
  await flush();
  await turnOffNativePush({ plugin: p.plugin, post: h.post, store: s });
  assert.deepEqual(h.posts.at(-1), { path: '/api/push/unsubscribe', body: { deviceToken: 'tok-1' } });
  assert.equal(p.calls.at(-1), 'unregister');
  assert.equal(s.m.has(FCM_TOKEN_KEY), false);
  assert.equal(p.listeners.length, 0, 'no listener is left behind');
});

test('switching on again does not stack another pair of listeners', async () => {
  const p = phone(); const s = storage(); const h = house();
  for (let i = 0; i < 3; i++) await turnOnNativePush({ plugin: p.plugin, post: h.post, store: s, deviceLabel: 'android', onRefused: () => {} });
  assert.equal(p.listeners.length, 2);
});

test('a phone switched on before tokens were kept still gets turned off', async () => {
  const p = phone('older-tok'); const s = storage(); const h = house();
  await turnOffNativePush({ plugin: p.plugin, post: h.post, store: s });
  assert.deepEqual(h.posts, [{ path: '/api/push/unsubscribe', body: { deviceToken: 'older-tok' } }]);
  assert.equal(p.calls.at(-1), 'unregister');
  assert.equal(p.listeners.length, 0);
});

test('off still unregisters when the house cannot be reached', async () => {
  const p = phone(); const s = storage();
  s.setItem(FCM_TOKEN_KEY, 'tok-1');
  await turnOffNativePush({ plugin: p.plugin, post: async () => { throw new Error('offline'); }, store: s });
  assert.equal(p.calls.at(-1), 'unregister');
});

test('no token at all: it waits briefly, then unregisters anyway', async () => {
  const p = phone(null); const s = storage(); const h = house();
  await turnOffNativePush({ plugin: p.plugin, post: h.post, store: s, waitMs: 20 });
  assert.equal(h.posts.length, 0);
  assert.equal(p.calls.at(-1), 'unregister');
});

test('opening the app signs the phone up again, so a token the house lost comes back', async () => {
  const p = phone('tok-2'); const s = storage(); const h = house();
  s.setItem(FCM_TOKEN_KEY, 'tok-1');
  const plugin = { ...p.plugin, checkPermissions: async () => ({ receive: 'granted' }) };
  assert.equal(await refreshNativePush({ on: true, plugin, post: h.post, store: s, deviceLabel: 'android' }), true);
  await flush();
  assert.deepEqual(h.posts.map((x) => [x.path, x.body.deviceToken]), [['/api/push/subscribe', 'tok-2'], ['/api/push/unsubscribe', 'tok-1']]);
  assert.equal(s.m.get(FCM_TOKEN_KEY), 'tok-2');
  await refreshNativePush({ on: true, plugin, post: h.post, store: s, deviceLabel: 'android' });
  await flush();
  assert.equal(h.posts.at(-1)!.path, '/api/push/subscribe', 'the same token is never signed off');
});

test('opening the app with push off, or not allowed, does nothing and asks nothing', async () => {
  const p = phone(); const h = house();
  const plugin = (receive: string) => ({ ...p.plugin, checkPermissions: async () => ({ receive }) });
  assert.equal(await refreshNativePush({ on: false, plugin: plugin('granted'), post: h.post, store: storage(), deviceLabel: 'android' }), false);
  assert.equal(await refreshNativePush({ on: true, plugin: plugin('denied'), post: h.post, store: storage(), deviceLabel: 'android' }), false);
  assert.deepEqual([p.calls, h.posts], [[], []]);
});

test('says when the house has it, and when it would not take it', async () => {
  const said: Array<string | null> = [];
  const on = (post: any) => turnOnNativePush({ plugin: phone().plugin, post, store: storage(), deviceLabel: 'android', onRefused: () => {}, onSettled: (x) => said.push(x) });
  await on(async () => ({ ok: true })); await flush();
  await on(async () => ({ ok: false })); await flush();
  await on(async () => { throw new Error('dark'); }); await flush();
  assert.equal(said[0], null);
  assert.equal(said.length, 3);
  assert.ok(said[1] && said[2]);
});
