// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A tool that answers with pictures (discord_read_messages) on the router
// lanes (OpenRouter, Ollama, BYOK): OpenAI-compatible tool messages are text
// only, so the pictures follow as one user message after every tool message;
// the Anthropic shape puts them inside the tool_result.
//
// Run with: npx tsx --test src/services/router.tool-pictures.test.ts

import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anthropicToolResultContent,
  inferenceWithTools,
  openAiToolPicturesMessage,
  type InferenceEvent,
  type ProviderConfig,
  type ToolSchema,
} from './router.js';

const CONFIG: ProviderConfig = { openrouter: { api_key: 'test-key' } };
let originalFetch: typeof globalThis.fetch;
beforeEach(() => { originalFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = originalFetch; });

describe('tool pictures on the router lanes', () => {
  test('Anthropic tool_result carries the text, the label and the picture', () => {
    assert.equal(anthropicToolResultContent('plain'), 'plain');
    assert.deepEqual(anthropicToolResultContent('read', [{ label: 'pixel: a.png', data: 'AAAA', mimeType: 'image/png' }]), [
      { type: 'text', text: 'read' },
      { type: 'text', text: 'pixel: a.png' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    ]);
  });

  test('no pictures, no extra message', () => {
    assert.equal(openAiToolPicturesMessage([]), null);
  });

  test('OpenAI-compatible: the pictures follow every tool message as one user message', async () => {
    const tool: ToolSchema = { name: 'discord_read_messages', description: 'read', input_schema: { type: 'object' } };
    const bodies: any[] = [];
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      if (bodies.length === 1) {
        return Response.json({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [
          { id: 'c1', function: { name: 'discord_read_messages', arguments: '{}' } },
          { id: 'c2', function: { name: 'discord_read_messages', arguments: '{}' } },
        ] } }] });
      }
      return Response.json({ choices: [{ message: { content: 'cute photo', tool_calls: [] } }] });
    }) as typeof globalThis.fetch;

    const events: InferenceEvent[] = [];
    for await (const ev of inferenceWithTools(
      [{ role: 'user', content: 'what did they post?' }],
      'some/model', 'openrouter', CONFIG, [tool],
      async () => ({ ok: true, result: '{"messages":[]}', images: [{ label: 'pixel: a.png', data: 'AAAA', mimeType: 'image/png' }] }),
    )) events.push(ev);

    const second = bodies[1].messages;
    const roles = second.map((m: any) => m.role);
    assert.deepEqual(roles, ['user', 'assistant', 'tool', 'tool', 'user']);
    const pictures = second[4].content;
    assert.equal(pictures[0].type, 'text');
    assert.deepEqual(pictures.filter((p: any) => p.type === 'image_url').map((p: any) => p.image_url.url), [
      'data:image/png;base64,AAAA',
      'data:image/png;base64,AAAA',
    ]);
    assert.equal(second[2].content, '{"messages":[]}', 'the tool message stays text');
    const done = events.find((e) => e.type === 'done');
    assert.equal(done?.type === 'done' ? done.content : '', 'cute photo');
  });

  test('a failed tool never sends pictures', async () => {
    const tool: ToolSchema = { name: 't', description: 't', input_schema: { type: 'object' } };
    const bodies: any[] = [];
    globalThis.fetch = (async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      if (bodies.length === 1) return Response.json({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', function: { name: 't', arguments: '{}' } }] } }] });
      return Response.json({ choices: [{ message: { content: 'ok', tool_calls: [] } }] });
    }) as typeof globalThis.fetch;
    for await (const _ of inferenceWithTools([{ role: 'user', content: 'x' }], 'm', 'openrouter', CONFIG, [tool],
      async () => ({ ok: false, result: 'nope', images: [{ data: 'AAAA', mimeType: 'image/png' }] }))) { /* drain */ }
    assert.deepEqual(bodies[1].messages.map((m: any) => m.role), ['user', 'assistant', 'tool']);
  });
});
