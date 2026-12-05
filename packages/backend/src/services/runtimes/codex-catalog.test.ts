// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Codex model list, and the one change in how a turn reaches pi-ai 1.x:
// the raw Context is folded into a transcript at the edge.
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { codexCatalog, codexCatalogModel } from './codex-catalog.js';

test('the Codex list knows gpt-6.1-sol, as a Codex model on the ChatGPT backend', () => {
  const m = codexCatalogModel('gpt-6.1-sol');
  assert.ok(m, 'gpt-6.1-sol is known');
  assert.equal(m.api, 'openai-codex-responses');
  assert.equal(m.provider, 'openai-codex');
});

test('an id this pi-ai does not know comes back undefined, not a throw', () => {
  assert.equal(codexCatalogModel('gpt-0-nothing'), undefined);
  assert.ok(codexCatalog().length > 0);
});

test('a turn keeps its system prompt and tools when folded into a transcript', () => {
  const tool = { name: 'look', description: 'look around', parameters: { type: 'object', properties: {} } };
  const raw = {
    systemPrompt: 'You are the companion.',
    messages: [{ role: 'user' as const, content: 'hi', timestamp: 1 }],
    tools: [tool],
  };
  const t = normalizeContext(raw as never);
  const sys = t.messages[0] as { role: string; content?: unknown; tools?: { name: string }[] };
  assert.equal(sys.role, 'system', 'the prompt leads as a system message');
  assert.match(JSON.stringify(sys), /You are the companion\./);
  assert.match(JSON.stringify(sys), /"look"/, 'the tools ride with it');
  assert.equal((t.messages[1] as { role: string }).role, 'user', 'the conversation follows unchanged');
  assert.equal(raw.messages.length, 1, 'the running history is not touched');
});
