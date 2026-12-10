// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The palette knows its lane.
 *
 *  1. resolveCommandLane reads the dispatch resolver (resolveModelForTurn,
 *     stubbed here) as an owner's shared-lane turn and names the engine.
 *  2. Only the Claude SDK lane counts as sdk; routing='api' does not.
 *  3. The warm Claude lane reports the shared heartbeat key 'primary'.
 *  4. A resolver failure returns null (callers keep today's behavior).
 *  5. handleCommand: on lanes nothing is wired for (Codex), /cost /mcp
 *     /compact /clear /subagents answer with an honest toast and never touch
 *     the agent; /status keeps the house numbers and drops the SDK-only ones.
 *  6. On the SDK lane, /compact still passes through as prompt text, and
 *     commands outside the SDK-only set are not intercepted.
 *  7. Slice 2, warm Claude lane: /clear recycles the session (refused while a
 *     reply is in flight or with no running session), /status and /cost read
 *     the transcript usage.
 *  9. Slice 3: /mcp lists the warm and Codex lanes' servers, /compact on the
 *     warm lane recycles through the compaction seam and says so, /subagents
 *     is an honest panel on every lane.
 *  8. Slice 2, /model: no argument names the resolved model; an argument
 *     writes the thread row (never the house default), validated against
 *     MODEL_VARIANTS, Claude lanes only.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeModelRef } from '@bytelight/shared';
import { resolveCommandLane, type CommandLane, type LaneLevers, type LaneUsage } from './command-lane.js';
import type { LaneMcpServer } from './command-lane-readers.js';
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
const CODEX_LANE: CommandLane = { ...CLI_LANE, runtime: 'codex-cli', provider: 'codex-cli' as CommandLane['provider'], model: 'gpt-6.1-sol', engineLabel: 'the Codex lane', heartbeatSessionKey: null };

const USAGE: LaneUsage = {
  usage: {
    replies: 12, inputTokens: 3_400, outputTokens: 9_100,
    cacheReadTokens: 880_000, cacheWriteTokens: 61_000, contextTokens: 250_000,
    compactions: 1, model: 'claude-opus-5-5',
  },
  contextWindow: 1_000_000,
};

const WARM_MCP: LaneMcpServer[] = [
  { name: 'neuralis-core', source: 'brain', kind: 'http' },
  { name: 'neuralis', source: 'brain', kind: 'http' },
  { name: 'bytelight', source: 'house kit', kind: 'http' },
  { name: 'command-center', source: 'house', kind: 'http' },
];
const CODEX_MCP: LaneMcpServer[] = [
  { name: 'bytelight', source: 'house kit', kind: 'http' },
  { name: 'command-center', source: 'house', kind: 'http' },
];

function fakeServices(lane: CommandLane | null, levers: Partial<LaneLevers> = {}) {
  const calls: string[] = [];
  const agent = {
    processMessage: async (_t: string, prompt: string) => { calls.push(`process:${prompt}`); return ''; },
    getMcpStatus: () => { calls.push('getMcpStatus'); return []; },
    getContextUsage: () => { calls.push('getContextUsage'); return { tokensUsed: 0, contextWindow: 0 }; },
    getPresenceStatus: () => 'active',
    getQueueDepth: () => 0,
  };
  const stubLevers: LaneLevers = {
    laneTurn: (key) => { calls.push(`laneTurn:${key}`); return null; },
    laneWarm: (key) => { calls.push(`laneWarm:${key}`); return true; },
    requestRestart: (key) => { calls.push(`restart:${key}`); },
    readUsage: async (key) => { calls.push(`readUsage:${key}`); return USAGE; },
    writeThreadModel: (t, p, m) => { calls.push(`write:${t}:${p}:${m}`); },
    warmMcp: (key) => { calls.push(`warmMcp:${key}`); return WARM_MCP; },
    codexMcp: () => { calls.push('codexMcp'); return CODEX_MCP; },
    warmPresets: (key) => { calls.push(`warmPresets:${key}`); return []; },
    recentHelpers: (key) => { calls.push(`recentHelpers:${key}`); return []; },
    ...levers,
  };
  const services = {
    agent,
    registry: {},
    resolveLane: () => lane,
    levers: stubLevers,
  } as unknown as CommandServices;
  return { services, calls };
}

function result(res: Awaited<ReturnType<typeof handleCommand>>) {
  assert.equal(res.type, 'command_result');
  if (res.type !== 'command_result') throw new Error('not a command_result');
  return res as typeof res & { data?: { message?: string } };
}

for (const name of ['cost', 'compact', 'clear']) {
  test(`handleCommand /${name} on the Codex lane: honest toast, agent untouched`, async () => {
    const { services, calls } = fakeServices(CODEX_LANE);
    const res = result(await handleCommand(name, undefined, 'thread-1', services));
    assert.equal(res.name, name);
    assert.equal(res.success, false);
    assert.equal(res.display, 'toast');
    assert.equal(res.error, `This thread runs on the Codex lane (gpt-6.1-sol). /${name} isn't wired here yet.`);
    assert.deepEqual(calls, []);
  });
}

test('handleCommand /mcp on the warm Claude lane: lists what the lane loads, no secrets', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('mcp', undefined, 't', services));
  assert.equal(res.success, true);
  assert.equal(res.display, 'toast');
  assert.equal(
    res.data?.message,
    'The warm Claude lane loads 4: neuralis-core (brain, http), neuralis (brain, http), bytelight (house kit, http), command-center (house, http). Tool counts: unknown until used. Claude.ai connectors on the account aren\'t listed.',
  );
  assert.deepEqual(calls, ['warmMcp:primary']);
});

test('handleCommand /mcp on the warm Claude lane with no config files yet', async () => {
  const { services } = fakeServices(CLI_LANE, { warmMcp: () => [] });
  const res = result(await handleCommand('mcp', undefined, 't', services));
  assert.equal(res.data?.message, "The warm Claude lane has no MCP config files in its folder yet. They're written when it launches.");
});

test('handleCommand /mcp on the Codex lane: lists the daemon table', async () => {
  const { services, calls } = fakeServices(CODEX_LANE);
  const res = result(await handleCommand('mcp', undefined, 't', services));
  assert.equal(res.success, true);
  assert.equal(res.data?.message, 'The Codex lane loads 2: bytelight (house kit, http), command-center (house, http). Tool counts: unknown until used.');
  assert.deepEqual(calls, ['codexMcp']);
});

test('handleCommand /mcp on an API lane: still the honest toast', async () => {
  const api: CommandLane = { ...CODEX_LANE, runtime: 'openai-compat', provider: 'openrouter' as CommandLane['provider'], engineLabel: 'OpenRouter', model: 'some/model' };
  const { services, calls } = fakeServices(api);
  const res = result(await handleCommand('mcp', undefined, 't', services));
  assert.equal(res.success, false);
  assert.equal(res.error, "This thread runs on OpenRouter (some/model). /mcp isn't wired here yet.");
  assert.deepEqual(calls, []);
});

test('handleCommand /compact on the warm Claude lane: recycles through the seam and says it isn\'t a true compaction', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const log = console.log;
  console.log = () => {};
  try {
    const res = result(await handleCommand('compact', undefined, 't', services));
    assert.equal(res.success, true);
    assert.equal(res.data?.message, 'No true compaction on the warm Claude lane yet, so this is a fresh session instead. The last stretch of our chat comes with it, the same as /clear.');
  } finally {
    console.log = log;
  }
  assert.deepEqual(calls, ['laneTurn:primary', 'laneWarm:primary', 'restart:primary']);
});

test('handleCommand /compact refuses while the warm lane is mid-reply', async () => {
  const { services, calls } = fakeServices(CLI_LANE, { laneTurn: () => ({ threadId: 'x' }) });
  const res = result(await handleCommand('compact', undefined, 't', services));
  assert.equal(res.success, false);
  assert.equal(res.error, "We're mid-reply. Try /compact again once this answer lands.");
  assert.ok(!calls.some((c) => c.startsWith('restart')));
});

test('handleCommand /subagents on the warm Claude lane: models, none saved, nothing sent', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('subagents', undefined, 't', services));
  assert.equal(res.display, 'panel');
  const msg = res.data?.message ?? '';
  assert.match(msg, /^Helpers on the warm Claude lane\n\nHelper models\n  Fable 5\.2 +claude-fable-5-2/);
  assert.match(msg, /\nSaved presets \(0\)\n  None saved yet\.\n/);
  assert.match(msg, /\nRecently sent\n  None in the recent stretch of this session\.$/);
  assert.deepEqual(calls, ['warmPresets:primary', 'recentHelpers:primary']);
});

test('handleCommand /subagents on the warm Claude lane: presets and recent helpers listed', async () => {
  const { services } = fakeServices(CLI_LANE, {
    warmPresets: () => [{ name: 'plan-reviewer', description: 'Reviews plans', model: 'opus', where: 'user' }],
    recentHelpers: () => [{ description: 'Build slice 1', subagentType: 'general-purpose', model: 'opus', at: '' }],
  });
  const res = result(await handleCommand('subagents', undefined, 't', services));
  const msg = res.data?.message ?? '';
  assert.match(msg, /Saved presets \(1\)\n  plan-reviewer -> opus \(user\)\n    Reviews plans/);
  assert.match(msg, /Recently sent\n  Build slice 1 \(general-purpose, opus\)$/);
});

test('handleCommand /subagents on the warm Claude lane with no transcript: not tracked yet', async () => {
  const { services } = fakeServices(CLI_LANE, { recentHelpers: () => null });
  const res = result(await handleCommand('subagents', undefined, 't', services));
  assert.match(res.data?.message ?? '', /Recently sent\n  Not tracked yet: no session transcript to read\.$/);
});

test('handleCommand /subagents on the Codex lane: an honest panel', async () => {
  const { services, calls } = fakeServices(CODEX_LANE);
  const res = result(await handleCommand('subagents', undefined, 't', services));
  assert.equal(res.display, 'panel');
  assert.equal(res.success, true);
  assert.equal(res.data?.message, "Helpers on the Codex lane\n\nThis thread runs on the Codex lane (gpt-6.1-sol). Sending helpers from here isn't wired yet,\nso there are no helper models, saved presets or recent helpers to show.");
  assert.deepEqual(calls, []);
});

test('handleCommand /status on the Codex lane: names the engine, no token or MCP reads', async () => {
  const { services, calls } = fakeServices(CODEX_LANE);
  const res = result(await handleCommand('status', undefined, 't', services));
  assert.equal(res.success, true);
  const message = res.data?.message ?? '';
  assert.match(message, /^Engine: the Codex lane \(gpt-6\.1-sol\) \| Uptime: /);
  assert.match(message, /Tokens: not wired for this lane yet \| MCP: not wired for this lane yet$/);
  assert.deepEqual(calls, []);
});

test('handleCommand /status on the warm Claude lane: real context numbers', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('status', undefined, 't', services));
  assert.equal(res.success, true);
  const message = res.data?.message ?? '';
  assert.match(message, /^Engine: the warm Claude lane \(claude-opus-5-5\)/);
  assert.match(message, /Context: 250,000 \/ 1,000,000 \(25%\) \| MCP: not wired for this lane yet$/);
  assert.deepEqual(calls, ['readUsage:primary']);
});

test('handleCommand /status on the warm Claude lane with no transcript yet', async () => {
  const { services } = fakeServices(CLI_LANE, { readUsage: async () => null });
  const res = result(await handleCommand('status', undefined, 't', services));
  assert.match(res.data?.message ?? '', /Context: no session transcript yet/);
});

test('handleCommand /cost on the warm Claude lane: the session transcript numbers', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('cost', undefined, 't', services));
  assert.equal(res.success, true);
  assert.equal(
    res.data?.message,
    'Context: 250,000 / 1,000,000 (25%) | This session: 12 replies | In 3,400 / Out 9,100 | Cache read 880,000 / write 61,000 | Compactions: 1',
  );
  assert.deepEqual(calls, ['readUsage:primary']);
});

test('handleCommand /cost on the warm Claude lane with no transcript yet', async () => {
  const { services } = fakeServices(CLI_LANE, { readUsage: async () => null });
  const res = result(await handleCommand('cost', undefined, 't', services));
  assert.equal(res.data?.message, 'No session transcript yet on the warm Claude lane. Send a message first.');
});

test('handleCommand /clear on the warm Claude lane: recycles the session, touches nothing else', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const log = console.log;
  console.log = () => {};
  try {
    const res = result(await handleCommand('clear', undefined, 't', services));
    assert.equal(res.success, true);
    assert.equal(res.data?.message, 'Fresh session coming up. The last stretch of our chat comes with it.');
  } finally {
    console.log = log;
  }
  assert.deepEqual(calls, ['laneTurn:primary', 'laneWarm:primary', 'restart:primary']);
});

test('handleCommand /clear refuses while the warm lane is mid-reply', async () => {
  const { services, calls } = fakeServices(CLI_LANE, { laneTurn: () => ({ threadId: 'other' }) });
  const res = result(await handleCommand('clear', undefined, 't', services));
  assert.equal(res.success, false);
  assert.equal(res.error, "We're mid-reply. Try /clear again once this answer lands.");
  assert.ok(!calls.some((c) => c.startsWith('restart')));
});

test('handleCommand /clear with no running warm session: nothing to clear', async () => {
  const { services, calls } = fakeServices(CLI_LANE, { laneWarm: () => false });
  const res = result(await handleCommand('clear', undefined, 't', services));
  assert.equal(res.success, false);
  assert.equal(res.error, "The warm Claude lane isn't running right now, so there's nothing to clear.");
  assert.ok(!calls.some((c) => c.startsWith('restart')));
});

test('handleCommand on the SDK lane: /compact still passes through as prompt text', async () => {
  const { services } = fakeServices(SDK_LANE);
  // getThread reads the DB; no DB here, so it throws and handleCommand turns
  // that into an error toast. Either way the path taken is the passthrough,
  // not the honesty branch.
  const res = result(await handleCommand('compact', undefined, 't', services));
  assert.doesNotMatch(res.error ?? '', /isn't wired/);
});

test('handleCommand on the SDK lane: /mcp and /cost read the SDK state as today', async () => {
  const { services, calls } = fakeServices(SDK_LANE);
  assert.equal(result(await handleCommand('mcp', undefined, 't', services)).success, true);
  await handleCommand('cost', undefined, 't', services);
  assert.deepEqual(calls, ['getMcpStatus', 'getContextUsage']);
});

test("handleCommand: an unresolvable lane keeps today's behavior", async () => {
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

// --- /model ------------------------------------------------------------------

test('/model with no argument names the model this thread resolves to', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('model', undefined, 't', services));
  assert.equal(res.success, true);
  assert.equal(res.data?.message, 'This thread runs on Opus 5.5 (claude-opus-5-5), on the warm Claude lane.');
  assert.deepEqual(calls, []);
});

test('/model <id> writes the thread row on the thread\'s own Claude engine', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('model', 'claude-fable-5-2', 'thread-9', services));
  assert.equal(res.success, true);
  assert.equal(res.data?.message, 'This thread now runs on Fable 5.2 (claude-fable-5-2), starting with your next message.');
  assert.deepEqual(calls, ['write:thread-9:claude-cli:claude-fable-5-2']);
});

test('/model accepts the slug id and keeps the SDK provider on the SDK lane', async () => {
  const { services, calls } = fakeServices(SDK_LANE);
  const res = result(await handleCommand('model', 'opus-5-5', 'thread-9', services));
  assert.equal(res.success, true);
  assert.deepEqual(calls, ['write:thread-9:claude:claude-opus-5-5']);
});

test('/model refuses an unknown id and writes nothing', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('model', 'gpt-4o', 'thread-9', services));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Unknown model "gpt-4o". Use a Claude model id like claude-opus-5-5.');
  assert.deepEqual(calls, []);
});

test('/model refuses on a non-Claude engine and writes nothing', async () => {
  const { services, calls } = fakeServices(CODEX_LANE);
  const res = result(await handleCommand('model', 'claude-opus-5-5', 'thread-9', services));
  assert.equal(res.success, false);
  assert.equal(res.error, 'This thread runs on the Codex lane, and /model only knows Claude models. Use the model picker to change engines.');
  assert.deepEqual(calls, []);
});

test('/model <id> with no thread writes nothing', async () => {
  const { services, calls } = fakeServices(CLI_LANE);
  const res = result(await handleCommand('model', 'claude-opus-5-5', undefined, services));
  assert.equal(res.success, false);
  assert.equal(res.error, 'No active thread');
  assert.deepEqual(calls, []);
});
