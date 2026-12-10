// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Command system — registry for the dropdown, handlers for UI-only commands.
// Skills, custom commands, /compact, /clear all pass through to the Agent SDK as prompt text.
// On any other lane they answer for that lane or say plainly they are not wired (command-lane.ts).

import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import crypto from 'crypto';
import { MODEL_VARIANTS, type CommandRegistryEntry, type ServerMessage } from '@bytelight/shared';
import { scanSkills } from './skills.js';
import {
  getDb,
  getThread,
  createThread,
  getMessages,
  listThreads,
  getActiveTriggers,
  listTriggers,
  getRoutingThreadId,
  getThreadRoster,
  requireThreadRoster,
} from './db.js';
import { AgentService } from './agent.js';
import { Orchestrator } from './orchestrator.js';
import { getBytelightConfig } from '../config.js';
import type { ConnectionRegistry } from '../types.js';
import { errMessage } from '../util/errors.js';
import {
  resolveCommandLane,
  notWiredMessage,
  defaultLaneLevers,
  SDK_ONLY_COMMANDS,
  WARM_LANE_COMMANDS,
  type CommandLane,
  type LaneLevers,
  type LaneUsage,
  compactWarmLane,
} from './command-lane.js';
import type { LaneMcpServer } from './command-lane-readers.js';

// ---------------------------------------------------------------------------
// UI-only commands (we handle, never touch the agent)
// ---------------------------------------------------------------------------

const UI_COMMANDS: CommandRegistryEntry[] = [
  { name: 'new', description: 'Create a new named thread', category: 'builtin', args: '[name]' },
  { name: 'rename', description: 'Rename the current thread', category: 'builtin', args: '[name]' },
  { name: 'model', description: 'Switch the active model', category: 'builtin', args: '[model]' },
  { name: 'status', description: 'System status — uptime, MCP, queue', category: 'builtin' },
  { name: 'cost', description: 'Token usage for the current session', category: 'builtin' },
  { name: 'mcp', description: 'MCP server connection status', category: 'builtin' },
  { name: 'triggers', description: 'List active triggers and watchers', category: 'builtin' },
  { name: 'subagents', description: 'List helper subagent models and saved presets', category: 'builtin' },
  { name: 'retry', description: 'Retry the last message', category: 'builtin' },
  { name: 'wake', description: 'Trigger a manual wake cycle', category: 'builtin', args: '[type]' },
  { name: 'stop', description: 'Stop the current generation', category: 'builtin', clientOnly: true },
  { name: 'help', description: 'Show all available commands', category: 'builtin', clientOnly: true },
];

// SDK-handled commands (listed in dropdown, passed straight through as prompt)
const SDK_COMMANDS: CommandRegistryEntry[] = [
  { name: 'compact', description: 'Compact the conversation context', category: 'builtin' },
  { name: 'clear', description: 'Clear conversation and start fresh', category: 'builtin' },
];

// ---------------------------------------------------------------------------
// Custom command scanning (for dropdown discovery only)
// ---------------------------------------------------------------------------

let customCommandCache: { commands: { name: string; description: string }[]; scannedAt: number } | null = null;
const CACHE_MS = 60 * 1000;

function scanCustomCommands(): { name: string; description: string }[] {
  const config = getBytelightConfig();
  const commandsDir = join(config.agent.cwd, '.claude', 'commands');

  if (customCommandCache && (Date.now() - customCommandCache.scannedAt) < CACHE_MS) {
    return customCommandCache.commands;
  }

  try {
    if (!existsSync(commandsDir)) return [];

    const entries = readdirSync(commandsDir).filter(f => f.endsWith('.md'));
    const commands: { name: string; description: string }[] = [];

    for (const filename of entries) {
      const content = readFileSync(join(commandsDir, filename), 'utf-8');
      const fm = content.match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
      const name = fm.match(/^name:\s*(.+)$/m)?.[1]?.trim() || filename.replace('.md', '');
      const desc = fm.match(/^description:\s*(.+)$/m)?.[1]?.trim() || '';
      commands.push({ name, description: desc });
    }

    customCommandCache = { commands, scannedAt: Date.now() };
    return commands;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Registry builder (populates the dropdown)
// ---------------------------------------------------------------------------

export function buildCommandRegistry(): CommandRegistryEntry[] {
  const registry: CommandRegistryEntry[] = [...UI_COMMANDS, ...SDK_COMMANDS];

  for (const skill of scanSkills()) {
    registry.push({
      name: skill.dirName,
      description: skill.description.length > 120
        ? skill.description.substring(0, 120) + '...'
        : skill.description,
      category: 'skill',
    });
  }

  for (const cmd of scanCustomCommands()) {
    registry.push({
      name: cmd.name,
      description: cmd.description.length > 120
        ? cmd.description.substring(0, 120) + '...'
        : cmd.description,
      category: 'custom',
    });
  }

  return registry;
}

// ---------------------------------------------------------------------------
// Command dispatch
// ---------------------------------------------------------------------------

export interface CommandServices {
  agent: AgentService;
  orchestrator?: Orchestrator;
  registry: ConnectionRegistry;
  /** Test seam: which lane a thread runs on. Defaults to resolveCommandLane. */
  resolveLane?: (threadId: string | undefined) => CommandLane | null;
  /** Test seam: the heartbeat, transcript and settings pieces. Defaults to the real ones. */
  levers?: Partial<LaneLevers>;
}

function leversFor(services: CommandServices): LaneLevers {
  return { ...defaultLaneLevers, ...services.levers };
}

const UI_COMMAND_NAMES = new Set(UI_COMMANDS.filter(c => !c.clientOnly).map(c => c.name));

export async function handleCommand(
  name: string,
  args: string | undefined,
  threadId: string | undefined,
  services: CommandServices,
): Promise<ServerMessage> {
  // Ported from reference implementation (reference implementation) — adapted for byte-light.
  // Alias normalization: /agents matches Claude Code muscle memory but the
  // honest name here is /subagents. Accept both; canonicalize to /subagents
  // for dispatch and command_result reporting.
  if (name === 'agents') name = 'subagents';

  try {
    // SDK-only commands on another lane: say so, never pretend. When the
    // lane can't be resolved, keep today's behavior.
    if (SDK_ONLY_COMMANDS.has(name)) {
      const lane = (services.resolveLane ?? resolveCommandLane)(threadId);
      if (lane && !lane.sdk) {
        const warm = lane.runtime === 'claude-cli' && lane.heartbeatSessionKey !== null;
        if (warm && WARM_LANE_COMMANDS.has(name)) {
          switch (name) {
            case 'status': return await handleStatusOffSdk(services, lane);
            case 'cost': return await handleCostWarm(services, lane);
            case 'clear': return handleRecycleWarm('clear', threadId, services, lane);
            case 'compact': return handleRecycleWarm('compact', threadId, services, lane);
            case 'mcp': return handleMcpWarm(services, lane);
            case 'subagents': return handleSubagentsWarm(services, lane);
          }
        }
        if (name === 'status') return await handleStatusOffSdk(services, lane);
        if (name === 'mcp' && lane.runtime === 'codex-cli') return handleMcpCodex(services, lane);
        if (name === 'subagents') return handleSubagentsOffLane(lane);
        return {
          type: 'command_result',
          name,
          success: false,
          error: notWiredMessage(name, lane),
          display: 'toast',
        };
      }
    }

    if (UI_COMMAND_NAMES.has(name)) {
      switch (name) {
        case 'new': return handleNew(args, threadId);
        case 'rename': return handleRename(threadId, args);
        case 'model': return handleModel(args, threadId, services);
        case 'status': return await handleStatus(services);
        case 'cost': return handleCost(services);
        case 'mcp': return handleMcp(services);
        case 'triggers': return handleTriggers();
        case 'subagents': return handleSubagents();
        case 'retry': return await handleRetry(threadId, services);
        case 'wake': return await handleWake(args, services);
      }
    }

    // Everything else — pass through to the Agent SDK as prompt text
    if (!threadId) {
      return { type: 'command_result', name, success: false, error: 'No active thread', display: 'toast' };
    }

    const prompt = args ? `/${name} ${args}` : `/${name}`;
    const thread = getThread(threadId);
    await services.agent.processMessage(
      threadId,
      prompt,
      thread ? { name: thread.name, type: thread.type } : undefined,
      { platform: 'web' },
    );

    return { type: 'command_result', name, success: true, display: 'silent' };
  } catch (err) {
    return {
      type: 'command_result',
      name,
      success: false,
      error: errMessage(err),
      display: 'toast',
    };
  }
}

// ---------------------------------------------------------------------------
// UI command handlers
// ---------------------------------------------------------------------------

function handleNew(args: string | undefined, threadId: string | undefined): ServerMessage {
  const name = args?.trim();
  if (!name) {
    return { type: 'command_result', name: 'new', success: false, error: 'Usage: /new [thread name]', display: 'toast' };
  }

  const currentRoster = threadId ? getThreadRoster(threadId) : [];
  const routingThreadId = getRoutingThreadId();
  const inheritedRoster = currentRoster.length > 0
    ? currentRoster
    : routingThreadId
      ? getThreadRoster(routingThreadId)
      : [];
  if (inheritedRoster.length === 0) {
    return {
      type: 'command_result',
      name: 'new',
      success: false,
      error: 'The current thread and Home have no residents to seat.',
      display: 'toast',
    };
  }

  const thread = createThread({
    id: crypto.randomUUID(),
    name,
    type: 'named',
    createdAt: new Date().toISOString(),
    companionIds: requireThreadRoster(inheritedRoster.map((resident) => resident.id)),
  });

  return {
    type: 'command_result',
    name: 'new',
    success: true,
    data: { threadId: thread.id, message: `Thread "${thread.name}" created` },
    display: 'toast',
  };
}

function handleRename(threadId: string | undefined, args: string | undefined): ServerMessage {
  const newName = args?.trim();
  if (!newName) {
    return { type: 'command_result', name: 'rename', success: false, error: 'Usage: /rename [new name]', display: 'toast' };
  }
  if (!threadId) {
    return { type: 'command_result', name: 'rename', success: false, error: 'No active thread', display: 'toast' };
  }

  const thread = getThread(threadId);
  if (!thread) {
    return { type: 'command_result', name: 'rename', success: false, error: 'Thread not found', display: 'toast' };
  }

  getDb().prepare('UPDATE threads SET name = ? WHERE id = ?').run(newName, threadId);

  return {
    type: 'command_result',
    name: 'rename',
    success: true,
    data: { message: `Renamed "${thread.name}" to "${newName}"` },
    display: 'toast',
  };
}

function modelLabel(modelId: string): string {
  return MODEL_VARIANTS.find((v) => v.modelApiId === modelId)?.label ?? modelId;
}

// /model reads and writes the THREAD, not the house. With no argument it
// names what this thread actually resolves to (thread > companion > system
// row > config, the dispatch resolver). With one it writes the thread-scope
// row the chat-header pill writes (PUT /companion-settings/thread); the
// house-wide default (agent.model) is no longer touched from here.
function handleModel(args: string | undefined, threadId: string | undefined, services: CommandServices): ServerMessage {
  const wanted = args?.trim();
  const lane = (services.resolveLane ?? resolveCommandLane)(threadId);

  if (!wanted) {
    if (!lane) {
      return { type: 'command_result', name: 'model', success: false, error: "Couldn't work out this thread's model", display: 'toast' };
    }
    return {
      type: 'command_result',
      name: 'model',
      success: true,
      data: { message: `This thread runs on ${modelLabel(lane.model)} (${lane.model}), on ${lane.engineLabel}.` },
      display: 'toast',
    };
  }

  if (!threadId) {
    return { type: 'command_result', name: 'model', success: false, error: 'No active thread', display: 'toast' };
  }
  const variant = MODEL_VARIANTS.find((v) => v.modelApiId === wanted || v.id === wanted);
  if (!variant) {
    return { type: 'command_result', name: 'model', success: false, error: `Unknown model "${wanted}". Use a Claude model id like claude-opus-5-5.`, display: 'toast' };
  }
  if (!lane) {
    return { type: 'command_result', name: 'model', success: false, error: "Couldn't work out this thread's engine, so nothing changed", display: 'toast' };
  }
  // The model list is Claude-only, and the engine stays the one the thread
  // is on: Claude SDK or the warm Claude lane. Switching engines is the
  // picker's job, not a guess made here.
  if (lane.provider !== 'claude' && lane.provider !== 'claude-cli') {
    return {
      type: 'command_result',
      name: 'model',
      success: false,
      error: `This thread runs on ${lane.engineLabel}, and /model only knows Claude models. Use the model picker to change engines.`,
      display: 'toast',
    };
  }

  leversFor(services).writeThreadModel(threadId, lane.provider, variant.modelApiId);

  // True on both Claude lanes: nothing is mid-flight-swapped. The SDK lane
  // opens a session for the new model on the next message (bridged with
  // recent history); the warm lane recycles onto it when the next message
  // arrives and reopens the same conversation.
  return {
    type: 'command_result',
    name: 'model',
    success: true,
    data: { message: `This thread now runs on ${variant.label} (${variant.modelApiId}), starting with your next message.` },
    display: 'toast',
  };
}

async function handleStatus(services: CommandServices): Promise<ServerMessage> {
  const mem = process.memoryUsage();
  const orchestratorTasks = services.orchestrator ? await services.orchestrator.getStatus() : [];
  const mcpServers = services.agent.getMcpStatus();
  const uptimeH = Math.floor(process.uptime() / 3600);
  const uptimeM = Math.floor((process.uptime() % 3600) / 60);
  const connected = mcpServers.filter(s => s.status === 'connected').length;
  const usage = services.agent.getContextUsage();

  const tokenSummary = usage.tokensUsed > 0
    ? usage.contextWindow > 0
      ? `${usage.tokensUsed.toLocaleString()}/${usage.contextWindow.toLocaleString()}`
      : `${usage.tokensUsed.toLocaleString()}/unknown`
    : 'no session';

  const message = [
    `Uptime: ${uptimeH}h ${uptimeM}m`,
    `Mem: ${Math.round(mem.heapUsed / 1024 / 1024)}MB`,
    `Presence: ${services.agent.getPresenceStatus()}`,
    `MCP: ${connected}/${mcpServers.length}`,
    `Tokens: ${tokenSummary}`,
    `Queue: ${services.agent.getQueueDepth()}`,
    `Tasks: ${orchestratorTasks.length}`,
  ].join(' | ');

  return {
    type: 'command_result',
    name: 'status',
    success: true,
    data: { message },
    display: 'toast',
  };
}

// /status off the SDK lane: the house-level numbers are real on every lane;
// MCP and token counts are SDK session state, so they are left out rather
// than shown as 0/0 or 'no session'.
function contextLine(u: LaneUsage): string {
  const pct = u.contextWindow > 0 ? ` (${Math.round((u.usage.contextTokens / u.contextWindow) * 100)}%)` : '';
  return `${u.usage.contextTokens.toLocaleString()} / ${u.contextWindow.toLocaleString()}${pct}`;
}

async function handleStatusOffSdk(services: CommandServices, lane: CommandLane): Promise<ServerMessage> {
  const mem = process.memoryUsage();
  const warmKey = lane.runtime === 'claude-cli' ? lane.heartbeatSessionKey : null;
  let tokens = 'Tokens: not wired for this lane yet';
  if (warmKey) {
    const u = await leversFor(services).readUsage(warmKey);
    tokens = u ? `Context: ${contextLine(u)}` : 'Context: no session transcript yet';
  }
  const orchestratorTasks = services.orchestrator ? await services.orchestrator.getStatus() : [];
  const uptimeH = Math.floor(process.uptime() / 3600);
  const uptimeM = Math.floor((process.uptime() % 3600) / 60);

  const message = [
    `Engine: ${lane.engineLabel} (${lane.model})`,
    `Uptime: ${uptimeH}h ${uptimeM}m`,
    `Mem: ${Math.round(mem.heapUsed / 1024 / 1024)}MB`,
    `Presence: ${services.agent.getPresenceStatus()}`,
    `Queue: ${services.agent.getQueueDepth()}`,
    `Tasks: ${orchestratorTasks.length}`,
    tokens,
    'MCP: not wired for this lane yet',
  ].join(' | ');

  return {
    type: 'command_result',
    name: 'status',
    success: true,
    data: { message },
    display: 'toast',
  };
}

// /cost on the warm Claude lane: the lane's live transcript, the same read
// the context gauge makes. The warm session is shared by every thread on
// this lane, so the numbers are the session's, not one thread's.
async function handleCostWarm(services: CommandServices, lane: CommandLane): Promise<ServerMessage> {
  const u = await leversFor(services).readUsage(lane.heartbeatSessionKey!);
  if (!u) {
    return {
      type: 'command_result',
      name: 'cost',
      success: true,
      data: { message: 'No session transcript yet on the warm Claude lane. Send a message first.' },
      display: 'toast',
    };
  }
  const { usage } = u;
  const message = [
    `Context: ${contextLine(u)}`,
    `This session: ${usage.replies.toLocaleString()} replies`,
    `In ${usage.inputTokens.toLocaleString()} / Out ${usage.outputTokens.toLocaleString()}`,
    `Cache read ${usage.cacheReadTokens.toLocaleString()} / write ${usage.cacheWriteTokens.toLocaleString()}`,
    ...(usage.compactions > 0 ? [`Compactions: ${usage.compactions}`] : []),
  ].join(' | ');
  return { type: 'command_result', name: 'cost', success: true, data: { message }, display: 'toast' };
}

// /clear and /compact on the warm Claude lane: recycle the session into a new
// conversation. A plain restart request builds a new room (only a setting
// change or a watchdog kill reopens the old one, see shouldResumeLaunch), and
// the first turn after it re-primes from the thread's recent messages.
// Nothing in the database is touched: no messages, no memory, no sidecar rows
// (the warm lane doesn't resume from those, and wiping them would only change
// how the OTHER engines pick this thread back up).
//
// /compact goes through compactWarmLane, the seam where a verified real
// compaction can replace the recycle; until then it says plainly what it did.
function handleRecycleWarm(
  command: 'clear' | 'compact',
  threadId: string | undefined,
  services: CommandServices,
  lane: CommandLane,
): ServerMessage {
  const key = lane.heartbeatSessionKey!;
  const levers = leversFor(services);
  if (levers.laneTurn(key)) {
    return {
      type: 'command_result',
      name: command,
      success: false,
      error: `We're mid-reply. Try /${command} again once this answer lands.`,
      display: 'toast',
    };
  }
  if (!levers.laneWarm(key)) {
    return {
      type: 'command_result',
      name: command,
      success: false,
      error: `The warm Claude lane isn't running right now, so there's nothing to ${command}.`,
      display: 'toast',
    };
  }

  let message: string;
  if (command === 'clear') {
    levers.requestRestart(key);
    message = 'Fresh session coming up. The last stretch of our chat comes with it.';
  } else {
    const outcome = compactWarmLane(key, levers);
    message = outcome === 'compacted'
      ? 'Compacted. Same session, lighter load.'
      : "No true compaction on the warm Claude lane yet, so this is a fresh session instead. The last stretch of our chat comes with it, the same as /clear.";
  }
  console.log(`[Commands] /${command} recycled warm lane "${key}"${threadId ? ` from thread ${threadId}` : ''}`);
  return { type: 'command_result', name: command, success: true, data: { message }, display: 'toast' };
}

function mcpList(servers: LaneMcpServer[]): string {
  return servers.map((s) => `${s.name} (${s.source}, ${s.kind})`).join(', ');
}

// /mcp on the warm Claude lane: what it launches with, read from the files in
// its folder (and ~/.claude.json). No live probe of the running CLI, so tool
// counts are unknown until the lane uses them. Names and kinds only.
function handleMcpWarm(services: CommandServices, lane: CommandLane): ServerMessage {
  const servers = leversFor(services).warmMcp(lane.heartbeatSessionKey!);
  const message = servers.length === 0
    ? "The warm Claude lane has no MCP config files in its folder yet. They're written when it launches."
    : `The warm Claude lane loads ${servers.length}: ${mcpList(servers)}. Tool counts: unknown until used. Claude.ai connectors on the account aren't listed.`;
  return { type: 'command_result', name: 'mcp', success: true, data: { message, servers }, display: 'toast' };
}

// /mcp on the Codex lane: the table its daemon is launched with (house belt +
// the house .mcp.json, codexAppServerArgs). A change to .mcp.json reaches the
// daemon at its next launch.
function handleMcpCodex(services: CommandServices, lane: CommandLane): ServerMessage {
  const servers = leversFor(services).codexMcp();
  const message = `${lane.engineLabel === 'the Codex lane' ? 'The Codex lane' : lane.engineLabel} loads ${servers.length}: ${mcpList(servers)}. Tool counts: unknown until used.`;
  return { type: 'command_result', name: 'mcp', success: true, data: { message, servers }, display: 'toast' };
}

function claudeHelperModels(): { id: string; label: string }[] {
  return MODEL_VARIANTS
    .filter((v) => v.modelApiId.startsWith('claude-'))
    .map((v) => ({ id: v.modelApiId, label: v.label }));
}

function sentAt(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('en-US', {
      timeZone: getBytelightConfig().identity?.timezone || undefined,
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  } catch {
    return d.toISOString();
  }
}

// /subagents on the warm Claude lane: the models it can send, the presets its
// session actually sees (every .claude/agents from its folder up to the repo
// root, then ~/.claude/agents), and the last helpers its transcript records.
function handleSubagentsWarm(services: CommandServices, lane: CommandLane): ServerMessage {
  const levers = leversFor(services);
  const key = lane.heartbeatSessionKey!;
  const models = claudeHelperModels();
  const presets = levers.warmPresets(key);
  const recent = levers.recentHelpers(key);

  const lines: string[] = [];
  lines.push(`Helpers on ${lane.engineLabel}`);
  lines.push('');
  lines.push('Helper models');
  for (const m of models) lines.push(`  ${m.label.padEnd(16)} ${m.id}`);
  lines.push('');
  lines.push(`Saved presets (${presets.length})`);
  if (presets.length === 0) {
    lines.push('  None saved yet.');
  } else {
    for (const p of presets) {
      lines.push(`  ${p.name} -> ${p.model} (${p.where})`);
      if (p.description) lines.push(`    ${p.description}`);
    }
  }
  lines.push('');
  lines.push('Recently sent');
  if (recent === null) {
    lines.push('  Not tracked yet: no session transcript to read.');
  } else if (recent.length === 0) {
    lines.push('  None in the recent stretch of this session.');
  } else {
    for (const h of recent) {
      const when = sentAt(h.at);
      lines.push(`  ${when ? `${when}  ` : ''}${h.description} (${h.subagentType}${h.model ? `, ${h.model}` : ''})`);
    }
  }

  const summary = `${models.length} helper models, ${presets.length} saved preset${presets.length === 1 ? '' : 's'}, ${recent === null ? 'recent helpers not tracked' : `${recent.length} sent recently`}`;
  return {
    type: 'command_result',
    name: 'subagents',
    success: true,
    data: { message: lines.join('\n'), summary, models, subagents: presets, recent: recent ?? [] },
    display: 'panel',
  };
}

// /subagents on the Codex and API lanes: nothing here sends helpers there yet.
function handleSubagentsOffLane(lane: CommandLane): ServerMessage {
  const message = [
    `Helpers on ${lane.engineLabel}`,
    '',
    `This thread runs on ${lane.engineLabel} (${lane.model}). Sending helpers from here isn't wired yet,`,
    'so there are no helper models, saved presets or recent helpers to show.',
  ].join('\n');
  return {
    type: 'command_result',
    name: 'subagents',
    success: true,
    data: { message, summary: 'not wired on this lane yet', models: [], subagents: [], recent: [] },
    display: 'panel',
  };
}

function handleCost(services: CommandServices): ServerMessage {
  const usage = services.agent.getContextUsage();

  if (usage.tokensUsed > 0 && usage.contextWindow <= 0) {
    return {
      type: 'command_result',
      name: 'cost',
      success: true,
      data: { message: `Tokens: ${usage.tokensUsed.toLocaleString()} used; context window not reported by Claude Code` },
      display: 'toast',
    };
  }

  const message = usage.tokensUsed > 0
    ? `Tokens: ${usage.tokensUsed.toLocaleString()} / ${usage.contextWindow.toLocaleString()} (${Math.round((usage.tokensUsed / usage.contextWindow) * 100)}%)`
    : 'No active session — send a message first to start tracking';

  return {
    type: 'command_result',
    name: 'cost',
    success: true,
    data: { message },
    display: 'toast',
  };
}

function handleMcp(services: CommandServices): ServerMessage {
  const servers = services.agent.getMcpStatus();
  const lines = servers.map(s => {
    const icon = s.status === 'connected' ? 'ok' : s.status;
    return `${s.name}: ${icon} (${s.toolCount} tools)`;
  });

  return {
    type: 'command_result',
    name: 'mcp',
    success: true,
    data: { message: lines.join(' | ') || 'No MCP servers configured' },
    display: 'toast',
  };
}

function handleTriggers(): ServerMessage {
  const active = getActiveTriggers();
  const all = listTriggers();
  const message = all.length === 0
    ? 'No triggers set'
    : `${active.length} active / ${all.length} total — ${all.map(t => `${t.label} (${t.kind}, ${t.status})`).join(', ')}`;

  return {
    type: 'command_result',
    name: 'triggers',
    success: true,
    data: { message },
    display: 'toast',
  };
}

// Ported from reference implementation (reference implementation) — adapted for byte-light.
// Lists the helper-agent surface from a user's point of view: available model
// choices for spawned workers plus named presets discovered in
// <AGENT_CWD>/.claude/agents/. Read-only discovery: no Agent SDK invocation,
// no token spend, no runtime spawning.
//
// byte-light adaptation: reference implementation sourced models from a `MODELS` table with a
// `minClaudeCodeVersion` field. byte-light's single source of truth is
// MODEL_VARIANTS (@bytelight/shared), which has no version field — we map
// { modelApiId, label } → { id, label } and omit the version badge.
function handleSubagents(): ServerMessage {
  const config = getBytelightConfig();
  const agentsDir = join(config.agent.cwd, '.claude', 'agents');
  const lines: string[] = [];
  const entries: { name: string; description: string; model: string }[] = [];
  const subagentModels = MODEL_VARIANTS
    .filter((v) => v.modelApiId.startsWith('claude-'))
    .map((v) => ({ id: v.modelApiId, label: v.label }));

  // CRLF-tolerant frontmatter regex — Windows .md files often have CRLF
  // endings, and a strict ^---\n match would silently fail to extract any
  // fields, producing entries with empty everything.
  const fmBlock = /^---\r?\n([\s\S]*?)\r?\n---/;

  lines.push('Subagent Models');
  lines.push('Pinned model IDs are safest for helper agents:');
  for (const model of subagentModels) {
    lines.push(`  ${model.label.padEnd(16)} ${model.id}`);
  }
  lines.push('');

  // Guard missing dir: return empty presets, not an error.
  if (!existsSync(agentsDir)) {
    lines.push('Named Presets');
    lines.push('  Saved helper workflows you can reuse by name.');
    lines.push('  None yet. Ask: "Save this workflow as a subagent preset called plan-reviewer."');
  } else {
    let files: string[] = [];
    try {
      files = readdirSync(agentsDir).filter(f => f.endsWith('.md'));
    } catch (err) {
      return {
        type: 'command_result',
        name: 'subagents',
        success: false,
        error: `Failed to read agents directory: ${errMessage(err)}`,
        display: 'toast',
      };
    }

    if (files.length === 0) {
      lines.push('Named Presets');
      lines.push('  Saved helper workflows you can reuse by name.');
      lines.push('  None yet. Ask: "Save this workflow as a subagent preset called plan-reviewer."');
    } else {
      for (const filename of files) {
        try {
          const content = readFileSync(join(agentsDir, filename), 'utf-8');
          const fm = content.match(fmBlock)?.[1] || '';
          const name = fm.match(/^name:\s*(.+)$/m)?.[1]?.trim() || filename.replace(/\.md$/, '');
          const description = fm.match(/^description:\s*(.+)$/m)?.[1]?.trim() || '';
          const model = fm.match(/^model:\s*(.+)$/m)?.[1]?.trim() || '(inherits parent)';
          entries.push({ name, description, model });
        } catch {
          // Skip unreadable / malformed files
        }
      }

      entries.sort((a, b) => a.name.localeCompare(b.name));

      const noun = entries.length === 1 ? 'preset' : 'presets';
      lines.push(`Named Presets (${entries.length} ${noun})`);
      lines.push('  Saved helper workflows you can reuse by name.');
      for (const e of entries) {
        lines.push(`  ${e.name} -> ${e.model}`);
        if (e.description) lines.push(`    ${e.description}`);
      }
    }
  }

  lines.push('');
  lines.push('How To Ask');
  lines.push('  "Send a Sonnet scout to inspect this bug."');
  lines.push('  "Use an Opus subagent to review this plan."');
  lines.push('  "Spawn a code worker for the backend part."');
  lines.push('  "Save this workflow as a subagent preset called plan-reviewer."');

  const message = lines.join('\n');
  const summary = `${subagentModels.length} pinned model choices, ${entries.length} named preset${entries.length === 1 ? '' : 's'}`;

  return {
    type: 'command_result',
    name: 'subagents',
    success: true,
    data: { message, summary, models: subagentModels, subagents: entries },
    display: 'panel',
  };
}

async function handleRetry(threadId: string | undefined, services: CommandServices): Promise<ServerMessage> {
  if (!threadId) {
    return { type: 'command_result', name: 'retry', success: false, error: 'No active thread', display: 'toast' };
  }

  const msgs = getMessages({ threadId, limit: 20 });
  const lastUserMsg = [...msgs].reverse().find(m => m.role === 'user');
  if (!lastUserMsg) {
    return { type: 'command_result', name: 'retry', success: false, error: 'No message found to retry', display: 'toast' };
  }

  const thread = getThread(threadId);
  await services.agent.processMessage(
    threadId,
    lastUserMsg.content,
    thread ? { name: thread.name, type: thread.type } : undefined,
    { platform: 'web' },
  );

  return { type: 'command_result', name: 'retry', success: true, display: 'silent' };
}

async function handleWake(args: string | undefined, services: CommandServices): Promise<ServerMessage> {
  if (!services.orchestrator) {
    return { type: 'command_result', name: 'wake', success: false, error: 'Orchestrator not running', display: 'toast' };
  }

  const wakeType = args?.trim() || 'manual';
  await services.orchestrator.triggerManualWake(wakeType);

  return {
    type: 'command_result',
    name: 'wake',
    success: true,
    data: { message: `Wake cycle triggered (${wakeType})` },
    display: 'toast',
  };
}
