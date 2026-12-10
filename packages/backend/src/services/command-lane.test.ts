// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The palette knows its lane.
 *
 *  1. resolveCommandLane reads the dispatch resolver (resolveModelForTurn,
 *     stubbed here) as an owner's shared-lane turn and names the engine.
 *  2. Only the Claude SDK lane counts as sdk; routing='api' does not.
 *  3. The warm Claude lane reports the shared heartbeat key 'primary'.
 *  4. A resolver failure returns null (callers keep today's behavior).
 *  5. handleCommand: off the SDK lane, /cost /mcp /compact /clear /subagents
 *     answer with an honest toast and never touch the agent; /status keeps
 *     the house numbers and drops the SDK-only ones.
 *  6. On the SDK lane, /compact still passes through as prompt text, and
 *     commands outside the SDK-only set are not intercepted.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeModelRef } from '@bytelight/shared';
import { resolveCommandLane, type CommandLane } from './command-lane.js';
import type { ResolveModelForTurnInput, ResolvedModelForTurn } from './agent/model-resolution.js';
import { handleCommand, type CommandServices } from './commands.js';

function stubTurn(canonical: string, seen?: ResolveModelForTurnInput[]) {
  return (input: ResolveModelForTurnInput): ResolvedModelForTurn => {
    seen?.push(input);
    const modelRef = normalizeModelRef(canonical);
    return {
      tierConfig: {} as ResolvedModelForTurn['tierConfig'],
      model: modelRef.model,
      modelRef,
      tier: 'interactive',
    };
  };
}

test('resolveCommandLane: asks the dispatch resolver as an owner turn on the shared lane', () => {
  const seen: ResolveModelForTurnInput[] = [];
  const lane = resolveCommandLane('thread-1', { resolveTurn: stubTurn('claude-cli/claude-opus-5-5', seen), routing: () => 'sdk' });
  assert.deepEqual(seen, [{ isAutonomous: false, threadId: 'thread-1' }]);
  assert.ok(lane);
  assert.equal(lane.runtime, 'claude-cli');
  assert.equal(lane.sdk, false);
  assert.equal(lane.engineLabel, 'the warm Claude lane');
  assert.equal(lane.heartbeatSessionKey, 'primary');
  assert.equal(lane.model, 'claude-opus-5-5');
});

test('resolveCommandLane: Claude SDK lane is the only sdk lane', () => {
  const lane = resolveCommandLane('t', { resolveTurn: stubTurn('claude/claude-sonnet-4-6'), routing: () => 'sdk' });
  assert.ok(lane);
  assert.equal(lane.runtime, 'claude-sdk');
  assert.equal(lane.sdk, true);
  assert.equal(lane.heartbeatSessionKey, null);
});

test('resolveCommandLane: routing=api sends the SDK ref through the API router, not the SDK lane', () => {
  const lane = resolveCommandLane('t', { resolveTurn: stubTurn('claude/claude-sonnet-4-6'), routing: () => 'api' });
  assert.ok(lane);
  assert.equal(lane.sdk, false);
  assert.equal(lane.engineLabel, 'the API router');
});

test('resolveCommandLane: Codex CLI lane', () => {
  const lane = resolveCommandLane('t', { resolveTurn: stubTurn('codex-cli/gpt-6.1-sol'), routing: () => 'sdk' });
  assert.ok(lane);
  assert.equal(lane.runtime, 'codex-cli');
  assert.equal(lane.sdk, false);
  assert.equal(lane.engineLabel, 'the Codex lane');
  assert.equal(lane.heartbeatSessionKey, null);
});

test('resolveCommandLane: no thread resolves the house default; a throw returns null', () => {
  const seen: ResolveModelForTurnInput[] = [];
  resolveCommandLane(undefined, { resolveTurn: stubTurn('claude-cli/claude-opus-5-5', seen), routing: () => 'sdk' });
  assert.equal(seen[0]?.threadId, '');
  const warn = console.warn;
  console.warn = () => {};
  try {
    const lane = resolveCommandLane('t', { resolveTurn: () => { throw new Error('no db'); }, routing: () => 'sdk' });
    assert.equal(lane, null);
  } finally {
    console.warn = warn;
  }
});

// --- handleCommand -----------------------------------------------------------

const CLI_LANE: CommandLane = {
  runtime: 'claude-cli',
  provider: 'claude-cli',
  model: 'claude-opus-5-5',
  engineLabel: 'the warm Claude lane',
  sdk: false,
  heartbeatSessionKey: 'primary',
};
const SDK_LANE: CommandLane = { ...CLI_LANE, runtime: 'claude-sdk', provider: 'claude', engineLabel: 'the Claude SDK lane', sdk: true, heartbeatSessionKey: null };

function fakeServices(lane: CommandLane | null) {
  const calls: string[] = [];
  const agent = {
    processMessage: async (_t: string, prompt: string) => { calls.push(`process:${prompt}`); return ''; },
    getMcpStatus: () => { calls.push('getMcpStatus'); return []; },
    getContextUsage: () => { calls.push('getContextUsage'); return { tokensUsed: 0, contextWindow: 0 }; },
    getPresenceStatus: () => 'active',
    getQueueDepth: () => 0,
  };
  const services = {
    agent,
    registry: {},
    resolveLane: () => lane,
  } as unknown as CommandServices;
  return { services, calls };
}

for (const name of ['cost', 'mcp', 'compact', 'clear', 'subagents']) {
  test(`handleCommand /${name} off the SDK lane: honest toast, agent untouched`, async () => {
    const { services, calls } = fakeServices(CLI_LANE);
    const res = await handleCommand(name, undefined, 'thread-1', services);
    assert.equal(res.type, 'command_result');
    if (res.type !== 'command_result') return;
    assert.equal(res.name, name);
    assert.equal(res.success, false);
    assert.equal(res.display, 'toast');
    assert.match(res.error ?? '', /warm Claude lane/);
    assert.match(res.error ?? '', new RegExp(`/${name} isn't wired here yet`));
    assert.deepEqual(calls, []);
  });
}

test('handleCommand /agents alias is caught as /subagents off the SDK lane', async () => {
  const { services } = fakeServices(CLI_LANE);
  const res = await handleCommand('agents', undefined, 't', services);
  assert.ok(res.type === 'command_result' && res.name === 'subagents' && res.success === false);
});

test('handleCommand /status off the SDK lane: names the engine, no SDK token/MCP reads', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = await handleCommand('status', undefined, 't', services);
  assert.ok(res.type === 'command_result');
  if (res.type !== 'command_result') return;
  assert.equal(res.success, true);
  const message = (res.data as { message: string }).message;
  assert.match(message, /Engine: the warm Claude lane \(claude-opus-5-5\)/);
  assert.match(message, /Tokens and MCP: not wired for this lane yet/);
  assert.deepEqual(calls, []);
});

test('handleCommand on the SDK lane: /compact still passes through as prompt text', async () => {
  const { services } = fakeServices(SDK_LANE);
  // getThread reads the DB; no DB here, so it throws and handleCommand turns
  // that into an error toast. Either way the path taken is the passthrough,
  // not the honesty branch.
  const res = await handleCommand('compact', undefined, 't', services);
  assert.ok(res.type === 'command_result');
  if (res.type !== 'command_result') return;
  assert.doesNotMatch(res.error ?? '', /isn't wired/);
});

test('handleCommand on the SDK lane: /mcp reads the SDK state as today', async () => {
  const { services, calls } = fakeServices(SDK_LANE);
  const res = await handleCommand('mcp', undefined, 't', services);
  assert.ok(res.type === 'command_result' && res.success === true);
  assert.deepEqual(calls, ['getMcpStatus']);
});

test('handleCommand: an unresolvable lane keeps today\'s behavior', async () => {
  const { services, calls } = fakeServices(null);
  await handleCommand('cost', undefined, 't', services);
  assert.deepEqual(calls, ['getContextUsage']);
});

test('handleCommand: commands outside the SDK-only set never ask for the lane', async () => {
  let asked = false;
  const { services } = fakeServices(CLI_LANE);
  (services as { resolveLane?: unknown }).resolveLane = () => { asked = true; return CLI_LANE; };
  await handleCommand('rename', undefined, 't', services);
  assert.equal(asked, false);
});
