// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The brain whose address and key are saved in the app (or the environment),
 * as a server every engine can be handed.
 *
 * The Claude CLI lane has its own wire (heartbeat/provision.ts). The other
 * engines take their servers from the app's list (mcp-bridge.ts), so the brain
 * joins that list here, read fresh each time and never written to it: the key
 * stays where it was saved.
 */
import { getBytelightConfig } from '../config.js';
import { listMcpServers, type McpServerRow } from './db/mcp-servers.js';
import { readMcpJson } from './mcp-json.js';
import { mindKey, mindUrl } from './mind-secrets.js';

/** A tool every Neuralis brain serves; its presence is how one is recognised. */
export const BRAIN_TOOL = 'mind_orient';

/** Never a real row's id: those start at 1. */
export const HOUSE_BRAIN_ID = 0;

/** The saved address and key, or null unless both are there. */
export function brainWire(): { url: string; key: string } | null {
  const url = mindUrl().trim().replace(/\/+$/, '');
  const key = mindKey().trim();
  return url && key ? { url, key } : null;
}

export function servesBrain(row: McpServerRow): boolean {
  try {
    const tools = JSON.parse(row.tools_cache ?? '[]') as unknown;
    return Array.isArray(tools) && tools.some((t) => (t as { name?: unknown } | null)?.name === BRAIN_TOOL);
  } catch {
    return false;
  }
}

const host = (url: string): string => { try { return new URL(url).host; } catch { return ''; } };

/**
 * The saved brain as a server, or null when there is none, or when the owner
 * already added one by hand (in the app, switched on or off, or in .mcp.json):
 * theirs is the one that counts, and its tools are never offered twice.
 */
export function houseBrainServer(): McpServerRow | null {
  const wire = brainWire();
  if (!wire) return null;
  const same = (url: string) => host(url) !== '' && host(url) === host(wire.url);
  try {
    if (listMcpServers().some((row) => row.name === 'neuralis' || same(row.url) || servesBrain(row))) return null;
    const file = readMcpJson(getBytelightConfig().agent.mcp_json_path);
    if (Object.entries(file).some(([name, s]) => /neuralis/i.test(name) || (s.type !== 'stdio' && same(s.url)))) return null;
  } catch {
    return null;
  }
  return {
    id: HOUSE_BRAIN_ID, name: 'neuralis', url: `${wire.url}/mcp`, api_key: wire.key, enabled: 1,
    tools_cache: null, last_discovered: null, created_at: '',
  };
}
