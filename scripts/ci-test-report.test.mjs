// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The advisory test run turns red only for what is new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, failuresIn, readKnown, summary } from './ci-test-report.mjs';

const tap = (fails, total = 10) => [
  'TAP version 13',
  ...fails.map((f, i) => `not ok ${i + 1} - ${f}`),
  '# Subtest: nested', '    not ok 1 - a subtest is not counted on its own',
  `# tests ${total}`, `# pass ${total - fails.length}`, `# fail ${fails.length}`,
].join('\n');
const known = readKnown('# comment\nbackend: the teacup shelf\nbackend: the house health check\n\n');

test('known failures alone stay green, and are listed', () => {
  const r = compare({ workspaces: ['backend'], logs: { backend: tap(['the teacup shelf', 'the house health check']) }, exits: { backend: 1 }, known, checkOutcome: 'success' });
  assert.equal(r.red, false);
  assert.deepEqual(r.stillKnown, ['backend: the teacup shelf', 'backend: the house health check']);
  assert.match(summary(r), /nothing new broke/);
});

test('a new failure turns it red and is named', () => {
  const r = compare({ workspaces: ['backend'], logs: { backend: tap(['the teacup shelf', 'lanterns stay lit']) }, exits: { backend: 1 }, known, checkOutcome: 'success' });
  assert.equal(r.red, true);
  assert.deepEqual(r.fresh, ['backend: lanterns stay lit']);
  assert.deepEqual(r.nowPassing, ['backend: the house health check']);
});

test('a failed type check or a suite that stopped early is red too', () => {
  assert.equal(compare({ workspaces: ['phone'], logs: { phone: tap([]) }, exits: { phone: 0 }, known, checkOutcome: 'failure' }).red, true);
  const crashed = compare({ workspaces: ['phone'], logs: { phone: 'TAP version 13\nError: cannot find module' }, exits: { phone: 1 }, known, checkOutcome: 'success' });
  assert.deepEqual(crashed.unfinished, ['phone']);
  assert.equal(crashed.red, true);
});

test('only top-level failures are read', () => {
  assert.deepEqual(failuresIn('shared', tap(['one'])), ['shared: one']);
});
