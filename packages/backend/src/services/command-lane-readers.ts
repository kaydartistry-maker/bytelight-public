// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * What the palette reads off disk for a lane: the MCP servers it loads, the
 * helper presets it can see, and the helpers it recently sent. Read-only,
 * no live probing of a running CLI, and nothing secret leaves here: server
 * names and kinds only, never a URL, header or env value.
 *
 * Every read goes through a small FileReader so tests can stub the disk.
 */

import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
import { PROJECT_ROOT } from '../config.js';
import { laneDirName } from './heartbeat/lane-dir.js';
import { HOUSE_MCP_FILENAME, NEURALIS_MCP_FILENAME, HOUSE_KIT_MCP_NAME } from './heartbeat/provision.js';
import { latestTranscriptFile } from './heartbeat/transcript-usage.js';

export interface FileReader {
  exists: (path: string) => boolean;
  readText: (path: string) => string;
  /** Directory entries; empty when the folder can't be read. */
  list: (path: string) => Array<{ name: string; isDir: boolean }>;
  /** The last `bytes` of a file (the whole file when smaller). */
  readTail: (path: string, bytes: number) => string;
}

export const diskReader: FileReader = {
  exists: (p) => existsSync(p),
  readText: (p) => readFileSync(p, 'utf-8'),
  list: (p) => {
    try {
      return readdirSync(p, { withFileTypes: true }).map((d) => ({ name: d.name, isDir: d.isDirectory() }));
    } catch {
      return [];
    }
  },
  readTail: (p, bytes) => {
    const size = statSync(p).size;
    const start = Math.max(0, size - bytes);
    const fd = openSync(p, 'r');
    try {
      const buf = Buffer.alloc(size - start);
      readSync(fd, buf, 0, buf.length, start);
      return buf.toString('utf-8');
    } finally {
      closeSync(fd);
    }
  },
};

/** The folder a warm Claude lane runs in (its cwd), same rule as the supervisor. */
export function warmLaneDir(key: string): string {
  return join(PROJECT_ROOT, 'data', 'heartbeat', laneDirName(key));
}

// ---------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------

export interface LaneMcpServer {
  name: string;
  /** Where it comes from, in plain words. */
  source: 'brain' | 'house kit' | 'house' | 'your Claude settings';
  kind: 'http' | 'sse' | 'stdio' | 'unknown';
}

function kindOf(entry: unknown): LaneMcpServer['kind'] {
  if (!entry || typeof entry !== 'object') return 'unknown';
  const e = entry as { type?: unknown; command?: unknown };
  if (e.type === 'http' || e.type === 'url') return 'http';
  if (e.type === 'sse' || e.type === 'stdio') return e.type;
  if (e.type === undefined) return 'stdio'; // .mcp.json's default, as readMcpJson reads it
  return 'unknown';
}

function serversIn(path: string, io: FileReader): Record<string, unknown> {
  if (!io.exists(path)) return {};
  try {
    const parsed = JSON.parse(io.readText(path)) as { mcpServers?: Record<string, unknown> };
    return parsed.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : {};
  } catch {
    return {};
  }
}

/**
 * The servers a warm Claude lane launches with: the two files provision.ts
 * writes into its folder (laneMcpArgs passes both to --mcp-config), plus any
 * user-scope or this-folder servers in ~/.claude.json, which Claude Code adds
 * on its own. Claude.ai connectors aren't on disk and aren't listed.
 */
export function readWarmLaneMcp(
  key: string,
  io: FileReader = diskReader,
  home: string = homedir(),
): LaneMcpServer[] {
  const dir = warmLaneDir(key);
  const out: LaneMcpServer[] = [];
  for (const [name, entry] of Object.entries(serversIn(join(dir, NEURALIS_MCP_FILENAME), io))) {
    out.push({ name, source: 'brain', kind: kindOf(entry) });
  }
  for (const [name, entry] of Object.entries(serversIn(join(dir, HOUSE_MCP_FILENAME), io))) {
    out.push({ name, source: name === HOUSE_KIT_MCP_NAME ? 'house kit' : 'house', kind: kindOf(entry) });
  }
  const userFile = join(home, '.claude.json');
  if (io.exists(userFile)) {
    try {
      const parsed = JSON.parse(io.readText(userFile)) as {
        mcpServers?: Record<string, unknown>;
        projects?: Record<string, { mcpServers?: Record<string, unknown> }>;
      };
      const user = { ...(parsed.mcpServers ?? {}), ...(parsed.projects?.[dir]?.mcpServers ?? {}) };
      for (const [name, entry] of Object.entries(user)) {
        if (out.some((s) => s.name === name)) continue;
        out.push({ name, source: 'your Claude settings', kind: kindOf(entry) });
      }
    } catch { /* unreadable: list what the lane's own files say */ }
  }
  return out;
}

/**
 * The servers the Codex lane's daemon launches with: the house belt plus every
 * server in the house .mcp.json (codexAppServerArgs overrides Codex's own
 * local table with exactly these).
 */
export function readCodexLaneMcp(mcpJsonPath: string, io: FileReader = diskReader): LaneMcpServer[] {
  const out: LaneMcpServer[] = [{ name: HOUSE_KIT_MCP_NAME, source: 'house kit', kind: 'http' }];
  for (const [name, entry] of Object.entries(serversIn(mcpJsonPath, io))) {
    if (name === HOUSE_KIT_MCP_NAME) continue;
    const kind = kindOf(entry);
    if (kind === 'unknown') continue; // readMcpJson drops these, so the daemon never gets them
    out.push({ name, source: 'house', kind });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helper presets (.claude/agents)
// ---------------------------------------------------------------------------

/**
 * The .claude/agents folders a Claude Code session in `cwd` reads, per the
 * documented lookup: every .claude/agents from the working directory up to the
 * repository root (closest wins on a name clash), then ~/.claude/agents.
 * Outside a repository only the working directory's own folder counts.
 */
export function presetDirsFor(cwd: string, io: FileReader = diskReader, home: string = homedir()): Array<{ dir: string; where: 'project' | 'user' }> {
  const start = resolve(cwd);
  let root: string | null = null;
  for (let d = start; ; d = dirname(d)) {
    if (io.exists(join(d, '.git'))) { root = d; break; }
    if (dirname(d) === d) break;
  }
  const project: string[] = [];
  if (root) {
    for (let d = start; ; d = dirname(d)) {
      project.push(join(d, '.claude', 'agents'));
      if (d === root || dirname(d) === d) break;
    }
  } else {
    project.push(join(start, '.claude', 'agents'));
  }
  return [
    ...project.map((dir) => ({ dir, where: 'project' as const })),
    { dir: join(home, '.claude', 'agents'), where: 'user' as const },
  ];
}

export interface HelperPreset {
  name: string;
  description: string;
  model: string;
  where: 'project' | 'user';
}

const FM_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---/;

function mdFilesUnder(dir: string, io: FileReader, depth = 0): string[] {
  if (depth > 4 || !io.exists(dir)) return [];
  const out: string[] = [];
  for (const e of io.list(dir)) {
    const p = join(dir, e.name);
    if (e.isDir) out.push(...mdFilesUnder(p, io, depth + 1));
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** Saved presets across the folders, closest first; a name seen once wins. */
export function readPresets(dirs: Array<{ dir: string; where: 'project' | 'user' }>, io: FileReader = diskReader): HelperPreset[] {
  const seen = new Map<string, HelperPreset>();
  for (const { dir, where } of dirs) {
    for (const file of mdFilesUnder(dir, io)) {
      try {
        const fm = io.readText(file).match(FM_BLOCK)?.[1] ?? '';
        const name = fm.match(/^name:\s*(.+)$/m)?.[1]?.trim() || file.split('/').pop()!.replace(/\.md$/, '');
        if (seen.has(name)) continue;
        seen.set(name, {
          name,
          description: fm.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? '',
          model: fm.match(/^model:\s*(.+)$/m)?.[1]?.trim() || 'inherits',
          where,
        });
      } catch { /* skip unreadable */ }
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Recently sent helpers (the lane's own transcript)
// ---------------------------------------------------------------------------

export interface SentHelper {
  description: string;
  subagentType: string;
  model?: string;
  at: string;
}

/** How much of the transcript's end is read. Transcripts run to hundreds of MB. */
export const HELPER_TAIL_BYTES = 8 * 1024 * 1024;

/**
 * The last helpers (Agent / Task tool calls) the lane's main conversation
 * sent, read from the end of its live transcript. Null when there is no
 * transcript to read.
 */
export function recentHelpers(
  key: string,
  limit = 5,
  io: FileReader = diskReader,
  findTranscript: (key: string) => { path: string } | null = latestTranscriptFile,
): SentHelper[] | null {
  const file = findTranscript(key);
  if (!file) return null;
  let text: string;
  try {
    text = io.readTail(file.path, HELPER_TAIL_BYTES);
  } catch {
    return null;
  }
  const found: SentHelper[] = [];
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"') || !(line.includes('"name":"Agent"') || line.includes('"name":"Task"'))) continue;
    let rec: { type?: string; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };
    try { rec = JSON.parse(line); } catch { continue; } // the first line of a tail is usually cut
    if (rec.type !== 'assistant' || rec.isSidechain) continue;
    const content = Array.isArray(rec.message?.content) ? rec.message!.content as Array<Record<string, unknown>> : [];
    for (const block of content) {
      if (block.type !== 'tool_use' || (block.name !== 'Agent' && block.name !== 'Task')) continue;
      const input = (block.input ?? {}) as Record<string, unknown>;
      found.push({
        description: typeof input.description === 'string' ? input.description : '(no description)',
        subagentType: typeof input.subagent_type === 'string' ? input.subagent_type : 'general-purpose',
        ...(typeof input.model === 'string' ? { model: input.model } : {}),
        at: rec.timestamp ?? '',
      });
    }
  }
  return found.slice(-limit).reverse();
}
