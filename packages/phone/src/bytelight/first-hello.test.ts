// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';

(globalThis as { document?: unknown }).document = { cookie: '' };
const { toPhoneMessage } = await import('./adapter');

const segments = [
  { type: 'thinking', content: '[Session recycled', summary: '' },
  { type: 'tool', toolId: 't', toolName: 'x' },
  { type: 'text', content: '**Teacup**\nHi Sam.' },
];
const row = (metadata: Record<string, unknown>) => toPhoneMessage({
  id: 'm', thread_id: 'home', sequence: 1, role: 'companion', content: '**Teacup**\nHi Sam.', content_type: 'text',
  created_at: '2026-01-01T00:00:00Z', metadata,
} as unknown as Parameters<typeof toPhoneMessage>[0]);

test('the first hello is just their words; every other message keeps its chips', () => {
  assert.deepEqual(row({ segments, firstHello: true }).segments?.map((s) => s.type), ['text']);
  assert.deepEqual(row({ segments }).segments?.map((s) => s.type), ['thinking', 'tool', 'text']);
});
