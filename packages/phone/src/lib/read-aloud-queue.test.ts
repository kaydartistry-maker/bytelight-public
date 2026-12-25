import test from 'node:test';
import assert from 'node:assert/strict';
import { readAloudQueue, playQueue, type QueuePlayer } from './read-aloud-queue';

function fakePlayer(refuse = false) {
  const log: string[] = [];
  const player: QueuePlayer = {
    src: '',
    onended: null,
    onerror: null,
    pause: () => { log.push('pause'); },
    load: () => { log.push(`load ${player.src}`); },
    play: () => { log.push(`play ${player.src}`); return refuse ? Promise.reject(new Error('held')) : Promise.resolve(); },
  };
  return { player, log };
}

test('the queue is the per-speaker sounds, in the order the house gives them', async () => {
  const urls = await readAloudQueue('m1', {
    stream: async () => ({ segments: [{ url: '/a' }, { url: '/b' }] }),
    whole: async () => { throw new Error('should not be asked'); },
  });
  assert.deepEqual(urls, ['/a', '/b']);
});

test('a house that refuses the queue still speaks, through the single file', async () => {
  const urls = await readAloudQueue('m1', {
    stream: async () => { throw new Error('HTTP 404'); },
    whole: async () => '/whole.mp3',
  });
  assert.deepEqual(urls, ['/whole.mp3']);
});

test('an empty queue falls back too, and a real failure reaches the caller', async () => {
  assert.deepEqual(await readAloudQueue('m1', { stream: async () => ({ segments: [] }), whole: async () => '/w' }), ['/w']);
  await assert.rejects(
    readAloudQueue('m1', { stream: async () => { throw new Error('x'); }, whole: async () => { throw new Error('voice_unavailable'); } }),
    /voice_unavailable/,
  );
});

test('sounds play one after another through the same player, then it says done', () => {
  const { player, log } = fakePlayer();
  const done: boolean[] = [];
  playQueue(player, ['/a', '/b'], { onDone: (q) => done.push(q), onHeld: () => {}, onBroken: () => {} });
  assert.deepEqual(log, ['pause', 'load /a', 'play /a']);
  player.onended?.();
  assert.deepEqual(log.slice(3), ['pause', 'load /b', 'play /b']);
  assert.deepEqual(done, []);
  player.onended?.();
  assert.deepEqual(done, [true]);
});

test('a single sound is not a queue, and a refused or broken sound is reported', async () => {
  const one = fakePlayer();
  const done: boolean[] = [];
  playQueue(one.player, ['/only'], { onDone: (q) => done.push(q), onHeld: () => {}, onBroken: () => {} });
  one.player.onended?.();
  assert.deepEqual(done, [false]);

  const held = fakePlayer(true);
  let heldBack = 0;
  let broken = 0;
  playQueue(held.player, ['/a'], { onDone: () => {}, onHeld: () => { heldBack += 1; }, onBroken: () => { broken += 1; } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(heldBack, 1);
  held.player.onerror?.();
  assert.equal(broken, 1);
});
