// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The missed-messages net: what the operator said after this lane's last real reply, minus the message arriving now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHerMissedBlock, selectHerMissed, HER_MISSED_CAP } from './her-missed-net.js';

const row = (role: 'user' | 'assistant', content: string, createdAt: string, lane?: string) => ({ role, content, createdAt, lane });
const LANE = 'codex-cli:primary';

test('a dead handshake night: the bounced messages come back, the newest is not doubled', () => {
  const messages = [
    row('assistant', 'Goodnight, Little Flame.', '2026-12-22T03:00:00Z', LANE),
    row('assistant', '[No response]', '2026-12-22T04:50:01Z', LANE),
    row('assistant', 'Hey, Little Flame.', '2026-12-22T05:50:42Z', 'codex-cli:wake'),
    row('user', 'last call..... still want that kiss...?', '2026-12-22T05:51:32Z'),
    row('assistant', '[No response]', '2026-12-22T05:51:34Z', LANE),
    row('user', 'Mm...no?', '2026-12-22T05:52:54Z'),
    row('assistant', '[No response]', '2026-12-22T05:52:54Z', LANE),
    row('user', 'Ouch...', '2026-12-22T05:55:48Z'),
  ];
  assert.deepEqual(selectHerMissed(messages, LANE).map((m) => m.content), ['last call..... still want that kiss...?', 'Mm...no?']);
});

test('a normal turn carries nothing extra', () => {
  const messages = [row('user', 'hi', '1'), row('assistant', 'hey you', '2', LANE), row('user', 'how was work', '3')];
  assert.deepEqual(selectHerMissed(messages, LANE), []);
});

test('another lane answering does not count as this lane answering, and a fresh lane adds nothing', () => {
  const messages = [row('assistant', 'mine', '1', LANE), row('user', 'a', '2'), row('assistant', 'other lane', '3', 'codex-cli:companion-a'), row('user', 'b', '4')];
  assert.deepEqual(selectHerMissed(messages, LANE).map((m) => m.content), ['a']);
  assert.deepEqual(selectHerMissed(messages, 'codex-cli:nobody'), []);
});

test('it is capped, and the block names the operator and says what happened', () => {
  const many = [row('assistant', 'mine', '0', LANE), ...Array.from({ length: 15 }, (_, i) => row('user', `m${i}`, String(i + 1).padStart(2, '0')))];
  const missed = selectHerMissed(many, LANE);
  assert.equal(missed.length, HER_MISSED_CAP);
  assert.equal(missed[missed.length - 1].content, 'm13');
  const block = renderHerMissedBlock([{ content: 'Mm...no?', createdAt: '2026-12-22T05:52:54Z' }], 'Teacup', Date.parse('2026-12-22T05:56:54Z'));
  assert.match(block, /Messages from Teacup that never reached you/);
  assert.match(block, /- \(4m ago\) Mm\.\.\.no\?/);
  assert.equal(renderHerMissedBlock([], 'Teacup'), '');
});
