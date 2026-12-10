// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The palette's disk readers, on a stubbed disk:
 *  - warm-lane MCP: the lane folder's two config files plus ~/.claude.json,
 *    names and kinds only (no URL, header or env ever comes back);
 *  - Codex-lane MCP: the house belt plus the house .mcp.json;
 *  - preset folders: every .claude/agents from the lane folder up to the
 *    repo root, then ~/.claude/agents; closest wins on a name clash;
 *  - recent helpers: Agent/Task calls from the transcript's tail, main
 *    conversation only, newest first.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  presetDirsFor,
  readCodexLaneMcp,
  readPresets,
  readWarmLaneMcp,
  recentHelpers,
  warmLaneDir,
  type FileReader,
} from './command-lane-readers.js';

function fakeDisk(files: Record<string, string>, dirs: string[] = []): FileReader {
  const dirSet = new Set(dirs);
  return {
    exists: (p) => p in files || dirSet.has(p),
    readText: (p) => {
      if (!(p in files)) throw new Error(`no file ${p}`);
      return files[p];
    },
    list: (p) => {
      const out = new Map<string, boolean>();
      for (const path of [...Object.keys(files), ...dirSet]) {
        if (!path.startsWith(p + '/')) continue;
        const rest = path.slice(p.length + 1);
        const [head, ...more] = rest.split('/');
        out.set(head, more.length > 0 || (dirSet.has(path) && more.length === 0 && !(path in files)));
      }
      return [...out].map(([name, isDir]) => ({ name, isDir }));
    },
    readTail: (p, bytes) => files[p].slice(-bytes),
  };
}

const HOME = '/home/someone';
const LANE = warmLaneDir('primary');

test('readWarmLaneMcp: brain wire, house kit, house servers and user settings, never a secret', () => {
  const io = fakeDisk({
    [join(LANE, 'neuralis-core.mcp.json')]: JSON.stringify({ mcpServers: {
      'neuralis-core': { type: 'http', url: 'https://brain.example/mcp/core', headers: { Authorization: 'Bearer ${MIND_API_KEY}' } },
      neuralis: { type: 'http', url: 'https://brain.example/mcp' },
    } }),
    [join(LANE, 'house.mcp.json')]: JSON.stringify({ mcpServers: {
      bytelight: { type: 'http', url: 'http://127.0.0.1:3002/mcp/belt' },
      'local-tool': { command: 'node', args: ['tool.js'], env: { TOKEN: 'sekrit' } },
      'odd-one': { type: 'websocket', url: 'ws://x' },
    } }),
    [join(HOME, '.claude.json')]: JSON.stringify({
      mcpServers: { 'user-thing': { type: 'sse', url: 'https://x.example/?key=sekrit' }, bytelight: { type: 'http', url: 'dup' } },
      projects: { [LANE]: { mcpServers: { 'here-only': { type: 'stdio', command: 'x' } } } },
    }),
  });
  const servers = readWarmLaneMcp('primary', io, HOME);
  assert.deepEqual(servers, [
    { name: 'neuralis-core', source: 'brain', kind: 'http' },
    { name: 'neuralis', source: 'brain', kind: 'http' },
    { name: 'bytelight', source: 'house kit', kind: 'http' },
    { name: 'local-tool', source: 'house', kind: 'stdio' },
    { name: 'odd-one', source: 'house', kind: 'unknown' },
    { name: 'user-thing', source: 'your Claude settings', kind: 'sse' },
    { name: 'here-only', source: 'your Claude settings', kind: 'stdio' },
  ]);
  assert.doesNotMatch(JSON.stringify(servers), /sekrit|Bearer|https?:|ws:/);
});

test('readWarmLaneMcp: nothing on disk is an empty list, a broken file is skipped', () => {
  assert.deepEqual(readWarmLaneMcp('primary', fakeDisk({}), HOME), []);
  const io = fakeDisk({ [join(LANE, 'house.mcp.json')]: '{not json' });
  assert.deepEqual(readWarmLaneMcp('primary', io, HOME), []);
});

test('readCodexLaneMcp: the house belt first, then the house .mcp.json (belt name not repeated)', () => {
  const io = fakeDisk({ '/house/.mcp.json': JSON.stringify({ mcpServers: {
    'command-center': { type: 'url', url: 'http://localhost:3002/mcp/cc' },
    bytelight: { type: 'http', url: 'nope' },
    odd: { type: 'websocket', url: 'ws://x' },
  } }) });
  assert.deepEqual(readCodexLaneMcp('/house/.mcp.json', io), [
    { name: 'bytelight', source: 'house kit', kind: 'http' },
    { name: 'command-center', source: 'house', kind: 'http' },
  ]);
  assert.deepEqual(readCodexLaneMcp('/missing.json', fakeDisk({})), [{ name: 'bytelight', source: 'house kit', kind: 'http' }]);
});

test('presetDirsFor: lane folder up to the repo root, then the user folder', () => {
  const io = fakeDisk({}, ['/repo/.git']);
  assert.deepEqual(presetDirsFor('/repo/data/heartbeat/primary', io, HOME), [
    { dir: '/repo/data/heartbeat/primary/.claude/agents', where: 'project' },
    { dir: '/repo/data/heartbeat/.claude/agents', where: 'project' },
    { dir: '/repo/data/.claude/agents', where: 'project' },
    { dir: '/repo/.claude/agents', where: 'project' },
    { dir: '/home/someone/.claude/agents', where: 'user' },
  ]);
});

test('presetDirsFor: outside a repo only the working folder counts', () => {
  assert.deepEqual(presetDirsFor('/tmp/lane', fakeDisk({}), HOME), [
    { dir: '/tmp/lane/.claude/agents', where: 'project' },
    { dir: '/home/someone/.claude/agents', where: 'user' },
  ]);
});

test('readPresets: reads frontmatter recursively, closest folder wins a name clash', () => {
  const io = fakeDisk({
    '/repo/lane/.claude/agents/reviewer.md': '---\nname: plan-reviewer\ndescription: Close one\nmodel: opus\n---\nbody',
    '/repo/.claude/agents/team/reviewer.md': '---\nname: plan-reviewer\ndescription: Far one\n---\n',
    '/home/someone/.claude/agents/scout.md': '---\r\nname: scout\r\ndescription: Looks around\r\n---\r\n',
    '/home/someone/.claude/agents/notes.txt': 'ignored',
  }, ['/repo/lane/.claude/agents', '/repo/.claude/agents', '/repo/.claude/agents/team', '/home/someone/.claude/agents']);
  const presets = readPresets([
    { dir: '/repo/lane/.claude/agents', where: 'project' },
    { dir: '/repo/.claude/agents', where: 'project' },
    { dir: '/home/someone/.claude/agents', where: 'user' },
  ], io);
  assert.deepEqual(presets, [
    { name: 'plan-reviewer', description: 'Close one', model: 'opus', where: 'project' },
    { name: 'scout', description: 'Looks around', model: 'inherits', where: 'user' },
  ]);
});

test('readPresets: no folders on disk means none saved', () => {
  assert.deepEqual(readPresets([{ dir: '/nowhere', where: 'user' }], fakeDisk({})), []);
});

function agentLine(description: string, at: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    ...extra,
    message: { content: [
      { type: 'text', text: 'sending one' },
      { type: 'tool_use', id: 'x', name: 'Agent', input: { description, subagent_type: 'general-purpose', model: 'opus', prompt: 'long brief' } },
    ] },
  });
}

test('recentHelpers: newest first, main conversation only, Task alias counted, cut first line ignored', () => {
  const lines = [
    '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Agent"', // a tail cut mid-line
    agentLine('First', '2026-12-10T10:00:00Z'),
    agentLine('Inside a helper', '2026-12-10T10:01:00Z', { isSidechain: true }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: '"name":"Agent" "tool_use"' }] } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-12-10T10:02:00Z', message: { content: [
      { type: 'tool_use', name: 'Task', input: { description: 'Old alias', subagent_type: 'Explore' } },
    ] } }),
    agentLine('Second', '2026-12-10T10:03:00Z'),
  ];
  const io = fakeDisk({ '/t.jsonl': lines.join('\n') + '\n' });
  const found = recentHelpers('primary', 5, io, () => ({ path: '/t.jsonl' }));
  assert.deepEqual(found, [
    { description: 'Second', subagentType: 'general-purpose', model: 'opus', at: '2026-12-10T10:03:00Z' },
    { description: 'Old alias', subagentType: 'Explore', at: '2026-12-10T10:02:00Z' },
    { description: 'First', subagentType: 'general-purpose', model: 'opus', at: '2026-12-10T10:00:00Z' },
  ]);
  assert.equal(recentHelpers('primary', 1, io, () => ({ path: '/t.jsonl' }))?.length, 1);
});

test('recentHelpers: no transcript is null (not tracked), not an empty list', () => {
  assert.equal(recentHelpers('primary', 5, fakeDisk({}), () => null), null);
});
