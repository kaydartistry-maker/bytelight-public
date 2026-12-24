// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playDiceRoll, throughSilentSwitch } from './house-sounds';

test('house sounds ask the phone for playback, so the ringer switch does not mute them', () => {
  const nav = { audioSession: { type: 'auto' } };
  assert.equal(throughSilentSwitch(nav), true);
  assert.equal(nav.audioSession.type, 'playback');
});

test('a phone without that setting is left alone, and nothing throws', () => {
  assert.equal(throughSilentSwitch({}), false);
  assert.equal(throughSilentSwitch(undefined), false);
  const locked = { audioSession: Object.freeze({ type: 'auto' }) };
  assert.equal(throughSilentSwitch(locked), false);
});

// A fake phone: an asleep audio engine and a window that records listeners.
function fakePhone() {
  const listeners = new Map<string, Set<() => void>>();
  const timers: (() => void)[] = [];
  const target = {
    addEventListener: (e: string, f: () => void) => { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e)!.add(f); },
    removeEventListener: (e: string, f: () => void) => { listeners.get(e)?.delete(f); },
    setTimeout: (f: () => void) => { timers.push(f); return timers.length; },
    clearTimeout: (n: number) => { timers[n - 1] = () => undefined; },
  };
  const audio = {
    state: 'suspended' as string,
    resume() { this.state = 'running'; return Promise.resolve(); },
    addEventListener() {}, removeEventListener() {},
  };
  const touch = (e: string) => [...(listeners.get(e) ?? [])].forEach((f) => f());
  const listening = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { target, audio, touch, listening, expire: () => timers.forEach((f) => f()) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('a sound with no time limit still plays on the first touch, however late', async () => {
  const { whenAwake } = await import('./house-sounds');
  const p = fakePhone();
  let played = 0;
  whenAwake(p.audio as unknown as AudioContext, () => { played += 1; }, null, p.target as never);
  p.expire(); // an hour goes by: nothing gives up
  assert.equal(played, 0);
  p.touch('touchend'); // an iPhone counts the finished tap
  await tick();
  assert.equal(played, 1);
  assert.equal(p.listening(), 0, 'it stops listening once it has played');
});

test('a sound with a time limit gives up quietly when nobody touches the screen', async () => {
  const { whenAwake } = await import('./house-sounds');
  const p = fakePhone();
  let played = 0;
  whenAwake(p.audio as unknown as AudioContext, () => { played += 1; }, 20_000, p.target as never);
  p.expire();
  p.touch('pointerdown');
  await tick();
  assert.equal(played, 0);
  assert.equal(p.listening(), 0);
});

test('click sounds: twelve to choose from, unique ids; with nothing chosen it is the wood tock', async () => {
  const { CLICK_STYLES, clickStyle, clickTarget } = await import('./house-sounds');
  assert.equal(CLICK_STYLES.length, 12);
  assert.equal(new Set(CLICK_STYLES.map((s) => s.id)).size, 12);
  assert.equal(clickStyle(), 'tock'); // no storage here, so the default
  // The picker's own rows are skipped by the house click, so auditioning plays one sound, not two.
  const row = { getAttribute: (name: string) => (name === 'data-own-sound' ? '' : null) };
  assert.equal(clickTarget({ closest: () => row }), null);
  const plain = { getAttribute: () => null };
  assert.equal(clickTarget({ closest: () => plain }), plain);
});

test('button clicks stay off until they are turned on', async () => {
  const { clickSoundsOn } = await import('./house-sounds');
  const store = new Map<string, string>();
  const g = globalThis as { localStorage?: unknown; window?: unknown };
  const had = { ls: g.localStorage, win: g.window };
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  try {
    assert.equal(clickSoundsOn(), false, 'a phone that never chose hears nothing');
    store.set('bytelight.click-sounds', 'on');
    assert.equal(clickSoundsOn(), true);
    store.set('bytelight.click-sounds', 'off');
    assert.equal(clickSoundsOn(), false);
  } finally { g.localStorage = had.ls; g.window = had.win; }
});

test('the d20 roll stays silent with house sounds off, and nothing throws', () => {
  const g = globalThis as unknown as { localStorage?: unknown; window?: unknown };
  const before = { localStorage: g.localStorage, window: g.window };
  let made = 0;
  g.localStorage = { getItem: () => 'off', setItem: () => undefined };
  g.window = { AudioContext: class { constructor() { made += 1; } } };
  try {
    assert.doesNotThrow(() => playDiceRoll());
    assert.equal(made, 0);
  } finally {
    g.localStorage = before.localStorage;
    g.window = before.window;
  }
});
