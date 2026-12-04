import assert from 'node:assert/strict';
import test from 'node:test';
import { archivistBanner, modelHint } from './archivist-status';

const base = {
  lastAttemptAt: null,
  lastRunAt: null,
  lastSuccessAt: null,
  lastOutcome: null,
  lastError: null,
  lastFallback: null,
  backlogMessages: 0,
  backlogThreads: 0,
} as const;

test('a clean run reads healthy with nothing underneath', () => {
  const b = archivistBanner({ ...base, lastOutcome: 'ok' });
  assert.equal(b.headline, 'healthy');
  assert.equal(b.tone, 'ok');
  assert.equal(b.detail, null);
});

test('a house that has never swept says so', () => {
  assert.equal(archivistBanner({ ...base }).headline, 'waiting for first run');
});

// Found Dec 3 2026: when Codex refuses the saved model the sweep now finishes
// on the house's engine. That must never read as plain "healthy": the owner
// has to be able to see that something other than her pick did the work.
test('a run that finished on a stand-in engine says so and shows why', () => {
  const note = 'codex/gpt-5.6-sol was refused by Codex, so this ran on sdk/haiku instead.';
  const b = archivistBanner({ ...base, lastOutcome: 'ok', lastFallback: note });
  assert.equal(b.headline, 'ran on a stand-in engine');
  assert.equal(b.tone, 'warn');
  assert.equal(b.detail, note);
});

test('an error outranks a fallback, and both are shown', () => {
  const b = archivistBanner({ ...base, lastOutcome: 'error', lastError: 'boom', lastFallback: 'stand-in used' });
  assert.equal(b.headline, 'needs attention');
  assert.equal(b.tone, 'error');
  assert.match(b.detail ?? '', /boom/);
  assert.match(b.detail ?? '', /stand-in used/);
});

test('an older backend with no lastFallback field still reads healthy', () => {
  const { lastFallback: _gone, ...old } = { ...base, lastOutcome: 'ok' as const };
  assert.equal(archivistBanner(old).headline, 'healthy');
});

test('the model box hint is marked as an example, never as what is running', () => {
  assert.equal(modelHint('gpt-5.6-sol'), 'e.g. gpt-5.6-sol');
  assert.equal(modelHint(''), 'model id');
});
