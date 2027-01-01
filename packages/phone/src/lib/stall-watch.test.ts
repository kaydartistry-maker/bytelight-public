// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isVoiceStalled, orStall, watchForStall } from './stall-watch.js';

test('a clip that keeps moving is left alone, one that stops is given up on', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stalled = 0;
  const watch = watchForStall(1000, () => { stalled += 1; });
  for (let i = 0; i < 5; i++) { t.mock.timers.tick(900); watch.moved(1000); }
  assert.equal(stalled, 0);
  t.mock.timers.tick(1000);
  assert.equal(stalled, 1);
});

test('a finished clip is never called stuck', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stalled = 0;
  watchForStall(1000, () => { stalled += 1; }).stop();
  t.mock.timers.tick(5000);
  assert.equal(stalled, 0);
});

test('a download that never answers fails as stuck, and a normal one just answers', async () => {
  await assert.rejects(orStall(new Promise(() => {}), 5), (err) => isVoiceStalled(err));
  assert.equal(await orStall(Promise.resolve('sound'), 1000), 'sound');
  await assert.rejects(orStall(Promise.reject(new Error('404')), 1000), (err) => !isVoiceStalled(err));
});
