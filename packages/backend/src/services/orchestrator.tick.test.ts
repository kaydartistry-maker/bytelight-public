// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The 60-second tick can never take the house down: one step that throws is
 * logged, the steps after it still run, and the tick itself resolves. An
 * unhandled rejection exits the process (server.ts), which would fail every
 * running Studio job, paid ones included.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runTickSteps } from './orchestrator.js';

test('a step that throws is logged, and the next steps still run', async () => {
  const ran: string[] = [];
  const logs: string[] = [];
  await runTickSteps([
    ['timers', () => { throw new Error('SQLITE_BUSY: database is locked'); }],
    ['triggers', async () => { ran.push('triggers'); }],
    ['intentions', async () => { throw new Error('config read failed'); }],
    ['familiar house', () => { ran.push('familiar house'); }],
  ], (m) => logs.push(m));
  assert.deepEqual(ran, ['triggers', 'familiar house']);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /timers.*SQLITE_BUSY/);
  assert.match(logs[1], /intentions.*config read failed/);
});

test('the orchestrator tick runs its steps through the guard', () => {
  const src = readFileSync(fileURLToPath(new URL('./orchestrator.ts', import.meta.url)), 'utf8');
  const tick = src.slice(src.indexOf('this.timerInterval = setInterval('), src.indexOf('}, 60 * 1000);'));
  assert.match(tick, /runTickSteps\(/);
  assert.doesNotMatch(tick, /await this\.checkTimers\(\);/);
});
