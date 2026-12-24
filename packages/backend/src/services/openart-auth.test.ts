// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOpenArtMcpUrl, managedServerKey } from './openart-auth.js';
import { BLOCKED_MANAGED_TOOLS, blockedManagedToolNames } from './mcp-bridge.js';

test('only the OpenArt MCP host signs in through Codex', () => {
  assert.equal(isOpenArtMcpUrl('https://mcp.openart.ai/mcp'), true);
  assert.equal(isOpenArtMcpUrl('https://mcp.openart.ai.evil.example/mcp'), false);
  assert.equal(isOpenArtMcpUrl('https://other-cloud.example.dev/mcp'), false);
  assert.equal(isOpenArtMcpUrl('not a url'), false);
});

test('a stored key always wins, and other servers without one get none', async () => {
  assert.equal(await managedServerKey('https://mcp.openart.ai/mcp', 'stored'), 'stored');
  assert.equal(await managedServerKey('https://teacup.example/mcp', null), null);
});

test('the OpenArt upgrade tool is blocked on every lane', () => {
  assert.ok(BLOCKED_MANAGED_TOOLS.has('openart_upgrade_confirm'));
  assert.deepEqual(blockedManagedToolNames(['OpenArt']), ['mcp__OpenArt__openart_upgrade_confirm']);
});
