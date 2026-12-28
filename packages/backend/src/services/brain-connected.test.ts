// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The brain's instructions go only to an engine that holds the brain's tools.
import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'brain-connected-'));
const mcpPath = join(home, 'mcp.json');
const { loadConfig, PROJECT_ROOT } = await import('../config.js');
const saved = { url: process.env.MIND_API_URL, key: process.env.MIND_API_KEY };
writeFileSync(join(home, 'config.yaml'), `agent:\n  cwd: "${PROJECT_ROOT}"\n  mcp_json_path: "${mcpPath}"\ncommand_center:\n  enabled: false\n`);
loadConfig(join(home, 'config.yaml'));

const { initDb } = await import('./db.js');
const servers = await import('./db/mcp-servers.js');
const { brainConnected } = await import('./brain-connected.js');
const { buildOrientationParts } = await import('./hooks.js');
const { thinNudge } = await import('./heartbeat/thin-nudge.js');
const { getDefaultWakePrompts } = await import('./orchestrator.js');

const BRAIN_WORDS = /neuralis|\bcortex\b|mind_orient|cortex_|soul_read/i;
const BIG_BLOCK = [{ scope: 'shared', label: 'notes', content: 'x'.repeat(9_000) }];
const OTHERS = ['claude-sdk', 'codex-cli', 'codex', 'openai-compat'];

function mcpJson(mcpServers: Record<string, unknown>): void {
  writeFileSync(mcpPath, JSON.stringify({ mcpServers }));
}

function addAppServer(tools: string[]): number {
  const row = servers.addMcpServer('memory', 'https://brain.example/mcp');
  servers.updateMcpServerToolsCache(row.id, JSON.stringify(tools.map((name) => ({ name }))), new Date().toISOString());
  return row.id;
}

async function orientation(runtimeId?: string) {
  return buildOrientationParts({
    threadId: 'main', threadName: 'Main', threadType: 'named', streamMsgId: 's', isAutonomous: false,
    registry: { getUserPresenceState: () => 'active', minutesSinceLastUserActivity: () => 0, getUserDeviceType: () => 'unknown', isUserConnected: () => true } as never,
    sessionId: null, platform: 'web', toolInsertions: [], getTextLength: () => 0, preview: true,
  } as never, true, undefined, undefined, runtimeId);
}

beforeEach(() => {
  delete process.env.MIND_API_URL;
  delete process.env.MIND_API_KEY;
  mcpJson({});
  initDb(':memory:');
});

after(() => {
  for (const [name, value] of [['MIND_API_URL', saved.url], ['MIND_API_KEY', saved.key]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  rmSync(home, { recursive: true, force: true });
});

test('a new house is never told about a brain, on any engine or in any wake', async () => {
  for (const engine of [undefined, 'claude-cli', ...OTHERS]) {
    assert.equal(brainConnected(engine), false);
    const parts = await orientation(engine);
    assert.ok(parts.some((p) => p.label === 'Chat tools'), 'the rest of the context still goes out');
    assert.doesNotMatch(parts.map((p) => p.content).join('\n'), BRAIN_WORDS);
  }
  assert.doesNotMatch(Object.values(getDefaultWakePrompts('Ivy')).join('\n'), BRAIN_WORDS);
  assert.match(thinNudge(BIG_BLOCK, 8_000), /to a canvas first, then rewrite/);
  assert.doesNotMatch(thinNudge(BIG_BLOCK, 8_000), BRAIN_WORDS);
});

test('the environment keys reach the Claude CLI lane, and only that one', async () => {
  process.env.MIND_API_URL = 'https://brain.example';
  assert.equal(brainConnected('claude-cli'), false, 'an address with no key is not a connection');
  process.env.MIND_API_KEY = 'test-key';
  assert.equal(brainConnected('claude-cli'), true);
  assert.ok((await orientation('claude-cli')).some((p) => p.label === 'Brain'));
  for (const engine of OTHERS) {
    assert.equal(brainConnected(engine), false);
    assert.ok(!(await orientation(engine)).some((p) => p.label === 'Brain'));
  }
  assert.match(getDefaultWakePrompts('Ivy').weekly_digest_prep, /Neuralis/);
  assert.match(thinNudge(BIG_BLOCK, 8_000), /to Cortex first/);
});

test('a brain added in the app reaches the other engines while it is switched on', () => {
  const id = addAppServer(['mind_orient', 'mind_feel']);
  for (const engine of OTHERS) assert.equal(brainConnected(engine), true);
  assert.equal(brainConnected('claude-cli'), false);
  servers.setMcpServerEnabled(id, false);
  assert.equal(brainConnected(), false);
});

test('some other server is not a brain', () => {
  addAppServer(['play', 'pause']);
  mcpJson({ calendar: { type: 'http', url: 'https://calendar.example/mcp' }, files: { command: 'files-mcp' } });
  assert.equal(brainConnected(), false);
});

test('a brain in .mcp.json counts, except under a name the Claude CLI lane skips', () => {
  mcpJson({ memory: { type: 'http', url: 'https://neuralis.example/mcp' } });
  for (const engine of ['claude-cli', ...OTHERS]) assert.equal(brainConnected(engine), true);
  mcpJson({ neuralis: { type: 'http', url: 'https://brain.example/mcp' } });
  assert.equal(brainConnected('claude-cli'), false);
  assert.equal(brainConnected('codex-cli'), true);
});
