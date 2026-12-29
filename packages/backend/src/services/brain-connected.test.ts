// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The brain's instructions go only to an engine that holds the brain's tools.
import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const home = mkdtempSync(join(tmpdir(), 'brain-connected-'));
const mcpPath = join(home, 'mcp.json');
const { loadConfig, PROJECT_ROOT } = await import('../config.js');
const saved = { url: process.env.MIND_API_URL, key: process.env.MIND_API_KEY };
writeFileSync(join(home, 'config.yaml'), `agent:\n  cwd: "${PROJECT_ROOT}"\n  mcp_json_path: "${mcpPath}"\ncommand_center:\n  enabled: false\n`);
loadConfig(join(home, 'config.yaml'));

const { initDb } = await import('./db.js');
const servers = await import('./db/mcp-servers.js');
const { brainConnected } = await import('./brain-connected.js');
const { setSecret, deleteSecret } = await import('./secrets.js');
const { getManagedServerConfigs, getRouterTools, executeRouterTool } = await import('./mcp-bridge.js');
const { buildNeuralisMcpConfig } = await import('./heartbeat/provision.js');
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

test('an address and key reach every engine, saved in the app or in the environment', async () => {
  const save: Array<[string, (name: string, value: string) => void]> = [
    ['environment', (name, value) => { process.env[name.toUpperCase()] = value; }],
    ['app', (name, value) => setSecret(name, value)],
  ];
  for (const [where, put] of save) {
    delete process.env.MIND_API_URL;
    delete process.env.MIND_API_KEY;
    put('mind_api_url', 'https://brain.example/');
    assert.equal(brainConnected(), false, 'an address with no key is not a connection');
    put('mind_api_key', 'test-key');
    for (const engine of ['claude-cli', ...OTHERS]) {
      assert.equal(brainConnected(engine), true, `${where}: ${engine}`);
      const brain = (await orientation(engine)).find((p) => p.label === 'Brain');
      assert.ok(brain, `${where}: ${engine}`);
      assert.equal(/neuralis-core/.test(brain.content), engine === 'claude-cli', 'only that lane has the pinned eight');
      assert.doesNotMatch(brain.content, /ours, not hers|currently EMPTY|63 tools|\bwe\b/);
    }
    assert.deepEqual(getManagedServerConfigs(), [{ name: 'neuralis', url: 'https://brain.example/mcp', apiKey: 'test-key' }]);
    const cli = buildNeuralisMcpConfig()!;
    assert.match(cli, /https:\/\/brain\.example\/mcp\/core/);
    assert.doesNotMatch(cli, /test-key/, 'the key never reaches the file');
  }
  assert.equal(servers.listMcpServers().length, 0, 'and is never copied into the servers table');
  assert.match(getDefaultWakePrompts('Ivy').weekly_digest_prep, /Neuralis/);
  assert.match(thinNudge(BIG_BLOCK, 8_000), /to Cortex first/);
});

test('one added by hand is the one that counts, even switched off', () => {
  setSecret('mind_api_url', 'https://brain.example');
  setSecret('mind_api_key', 'test-key');
  const id = addAppServer(['mind_orient']);
  assert.deepEqual(getManagedServerConfigs().map((s) => s.name), ['memory']);
  servers.setMcpServerEnabled(id, false);
  assert.deepEqual(getManagedServerConfigs(), []);
  assert.equal(brainConnected('codex-cli'), false);
  servers.deleteMcpServer(id);
  mcpJson({ neuralis: { type: 'http', url: 'https://elsewhere.example/mcp' } });
  assert.deepEqual(getManagedServerConfigs(), []);
});

test('the saved brain’s tools are found, called with its key, and dropped when the key goes', async () => {
  const seen: string[] = [];
  const brain = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push(`${req.url} ${req.headers.authorization}`);
      const msg = body ? JSON.parse(body) as { id?: number; method: string; params?: { name?: string } } : { method: '' };
      if (msg.id === undefined) { res.writeHead(202).end(); return; }
      const result = msg.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'b', version: '1' } }
        : msg.method === 'tools/list' ? { tools: [{ name: 'mind_orient', description: 'wake', inputSchema: { type: 'object', properties: {} } }] }
          : { content: [{ type: 'text', text: `called ${msg.params?.name}` }] };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    });
  });
  await new Promise<void>((r) => brain.listen(0, '127.0.0.1', r));
  try {
    setSecret('mind_api_url', `http://127.0.0.1:${(brain.address() as AddressInfo).port}`);
    setSecret('mind_api_key', 'test-key');
    assert.ok((await getRouterTools()).some((t) => t.name === 'mind_orient'));
    const said = await executeRouterTool('mind_orient', {});
    assert.equal(said.ok, true);
    assert.match(said.result, /called mind_orient/);
    assert.ok(seen.length > 0 && seen.every((s) => s === '/mcp Bearer test-key'), seen.join());
    deleteSecret('mind_api_key');
    assert.ok(!(await getRouterTools()).some((t) => t.name === 'mind_orient'));
  } finally {
    brain.close();
  }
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
