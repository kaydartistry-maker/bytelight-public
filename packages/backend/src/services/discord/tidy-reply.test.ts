import assert from 'node:assert/strict';
import test from 'node:test';
import { tidyStoredReply } from './tidy-reply.js';

// Like the real resolver, a code already resolved is left alone.
const tidy = (s: string) => s.replace(/(^|[^<]):robin_hearts:/g, '$1<:robin_hearts:155>');

test('the text and its text segments get the same tidy', () => {
  const meta = JSON.stringify({ segments: [
    { type: 'thinking', content: 'thought :robin_hearts:' },
    { type: 'text', content: 'Hi Robin :robin_hearts:' },
  ], other: 1 });
  const t = tidyStoredReply('Hi Robin :robin_hearts:', meta, tidy);
  assert.equal(t.content, 'Hi Robin <:robin_hearts:155>');
  const m = JSON.parse(t.metadata!);
  assert.equal(m.other, 1);
  assert.equal(m.segments[0].content, 'thought :robin_hearts:', 'thinking is left alone');
  assert.equal(m.segments[1].content, 'Hi Robin <:robin_hearts:155>');
  assert.deepEqual(t.segments, m.segments);
});

test('segments are tidied even when the text was already tidy', () => {
  const t = tidyStoredReply('Hi <:robin_hearts:155>', JSON.stringify({ segments: [{ type: 'text', content: 'Hi :robin_hearts:' }] }), tidy);
  assert.equal(t.content, undefined);
  assert.equal(JSON.parse(t.metadata!).segments[0].content, 'Hi <:robin_hearts:155>');
});

test('nothing to tidy, no metadata, or unreadable metadata changes nothing', () => {
  assert.deepEqual(tidyStoredReply('plain', JSON.stringify({ segments: [{ type: 'text', content: 'plain' }] }), tidy), {});
  assert.deepEqual(tidyStoredReply('plain', null, tidy), {});
  assert.deepEqual(tidyStoredReply('plain', '{oops', tidy), {});
});
