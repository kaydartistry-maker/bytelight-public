// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nextJobPollDelay } from './job-poll.js';

test('quick while a job runs, slower when idle, slowest after a failed ask', () => {
  assert.equal(nextJobPollDelay({ ok: true, activeCount: 2 }), 500);
  assert.equal(nextJobPollDelay({ ok: true, activeCount: 0 }), 2000);
  assert.equal(nextJobPollDelay({ ok: false, activeCount: 0 }), 5000);
});

test('Studio schedules its next ask in a finally, so one failed ask does not end the watch', () => {
  const src = readFileSync(fileURLToPath(new URL('./use-studio-state.ts', import.meta.url)), 'utf8');
  const start = src.indexOf("const r = await apiFetch('/api/studio/jobs');");
  const loop = src.slice(start, src.indexOf('void check();', start));
  assert.match(loop, /finally \{[\s\S]*?if \(alive\) timer = window\.setTimeout\(check, nextJobPollDelay\(/);
});
