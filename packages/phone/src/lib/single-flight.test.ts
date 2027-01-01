// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSingleFlight } from './single-flight.js';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('a second tap while the first is on its way does not run', async () => {
  const flight = createSingleFlight();
  let runs = 0;
  const gate = deferred();
  const first = flight(async () => { runs++; await gate.promise; return 'job-1'; });
  const second = flight(async () => { runs++; return 'job-2'; });
  assert.equal(await second, undefined);
  gate.resolve();
  assert.equal(await first, 'job-1');
  assert.equal(runs, 1);
});

test('once the first answers, the next tap runs (Queue another still works)', async () => {
  const flight = createSingleFlight();
  let runs = 0;
  await flight(async () => { runs++; });
  await flight(async () => { runs++; });
  assert.equal(runs, 2);
});

test('a failed call frees the button too', async () => {
  const flight = createSingleFlight();
  await assert.rejects(flight(async () => { throw new Error('offline'); }));
  let ran = false;
  await flight(async () => { ran = true; });
  assert.equal(ran, true);
});

test('Studio Generate goes through the guard', () => {
  const src = readFileSync(fileURLToPath(new URL('../components/studio/use-studio-state.ts', import.meta.url)), 'utf8');
  assert.match(src, /const handleGenerate = \(clip\?: ClipPick\) => generateFlight\(async \(\) => \{/);
});
