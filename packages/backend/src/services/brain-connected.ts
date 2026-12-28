// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Is a Neuralis brain's toolset really in a companion's hands?
 *
 * The brain is optional. The instructions for it (hooks.ts) used to go to every
 * house, so a new one was told about tools it never had. A brain can be wired
 * in three places, and they don't all reach the same engines:
 *
 *   MIND_API_URL + MIND_API_KEY in the environment: the Claude CLI lane
 *     (heartbeat/provision.ts buildNeuralisMcpConfig).
 *   A server added in the app: every engine except the Claude CLI lane.
 *   The house's .mcp.json: every engine. The Claude CLI lane keeps the names
 *     'neuralis' and 'neuralis-core' for its own wire and skips those.
 *
 * The same address and key saved in the app's Secrets turn on recall and the
 * journal but hand no engine the tools, so on their own they don't count here.
 */
import { getBytelightConfig } from '../config.js';
import { listMcpServers } from './db/mcp-servers.js';
import { buildNeuralisMcpConfig, laneOwnsMcpName } from './heartbeat/provision.js';
import { readMcpJson } from './mcp-json.js';

/** A tool every Neuralis brain serves; its presence is how one is recognised. */
const BRAIN_TOOL = 'mind_orient';

/** A brain added in the app: switched on, and seen to serve the brain's tools. */
function appServerIsBrain(): boolean {
  try {
    return listMcpServers().some((row) => {
      if (!row.enabled || !row.tools_cache) return false;
      const tools = JSON.parse(row.tools_cache) as unknown;
      return Array.isArray(tools) && tools.some((t) => (t as { name?: unknown } | null)?.name === BRAIN_TOOL);
    });
  } catch {
    return false;
  }
}

/** A brain in .mcp.json. Its tools aren't listed there, so the name or address says so. */
function fileServerIsBrain(onClaudeCli: boolean): boolean {
  try {
    return Object.entries(readMcpJson(getBytelightConfig().agent.mcp_json_path)).some(([name, server]) => {
      if (onClaudeCli && laneOwnsMcpName(name)) return false;
      const address = server.type === 'stdio' ? '' : server.url;
      return /neuralis/i.test(`${name} ${address}`);
    });
  } catch {
    return false;
  }
}

/** Whether this engine holds the brain's tools. With no engine named: whether any does. */
export function brainConnected(runtimeId?: string): boolean {
  const cli = runtimeId === 'claude-cli';
  if ((cli || !runtimeId) && buildNeuralisMcpConfig() !== null) return true;
  if (!cli && appServerIsBrain()) return true;
  return fileServerIsBrain(cli);
}
