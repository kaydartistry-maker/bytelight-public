// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Which engine a thread's turn actually runs on, for the slash-command
 * palette.
 *
 * The palette was built for the Claude Agent SDK lane, and several commands
 * (/status, /cost, /mcp, /compact, /clear, /subagents) read or drive state
 * only that lane has. Most threads now run on the warm Claude CLI lane or the
 * Codex lane, where those commands showed empty numbers or claimed success
 * without doing anything. This module answers "what lane is this thread on"
 * so the palette can say so honestly.
 *
 * No parallel resolver: it calls resolveModelForTurn, the same function
 * agent.ts uses at dispatch (companion_settings precedence: thread >
 * companion > system row > config). The palette dispatches like an owner's
 * chat turn on the shared lane (no room lane, not autonomous), and with
 * agent.multi_lane off a whole thread runs on that one engine.
 */

import type { ProviderId, RuntimeId, ThinkingEffort } from '@bytelight/shared';
import { getLocalBrainId } from './local-brain.js';
import { resolveModelForTurn, type ResolveModelForTurnInput, type ResolvedModelForTurn } from './agent/model-resolution.js';
import { getBytelightConfig } from '../config.js';
import { getHeartbeatSession, heartbeatLaneTurn, isHeartbeatLaneWarm } from './heartbeat/supervisor.js';
import {
  contextWindowFor,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  latestTranscriptFile,
  readSessionUsage,
  type SessionUsage,
} from './heartbeat/transcript-usage.js';
import { getCompanionSetting, upsertCompanionSetting } from './db/companion-settings.js';
import {
  presetDirsFor,
  readCodexLaneMcp,
  readPresets,
  readWarmLaneMcp,
  recentHelpers,
  warmLaneDir,
  type HelperPreset,
  type LaneMcpServer,
  type SentHelper,
} from './command-lane-readers.js';

export interface CommandLane {
  /** The runtime the turn dispatches to (claude-sdk, claude-cli, codex-cli, ...). */
  runtime: RuntimeId;
  provider: ProviderId;
  /** Provider-native model id. */
  model: string;
  /** Plain-words name for the engine, for toasts. */
  engineLabel: string;
  /** True only for the Claude Agent SDK lane, the one the palette was built for. */
  sdk: boolean;
  /**
   * The heartbeat session key for the warm Claude CLI lane, or null.
   * The shared CLI lane is the claudeCliRuntime singleton in
   * runtimes/index.ts, built with no sessionKey, and InteractiveCliRuntime
   * falls back to 'primary' (heartbeat/runtime.ts). Room lanes (one per
   * companion slug) only exist with agent.multi_lane on, which the palette
   * never dispatches through.
   */
  heartbeatSessionKey: string | null;
}

/** The shared warm Claude CLI lane's session key (see CommandLane.heartbeatSessionKey). */
export const SHARED_CLI_SESSION_KEY = 'primary';

export interface CommandLaneDeps {
  resolveTurn?: (input: ResolveModelForTurnInput) => ResolvedModelForTurn;
  /** agent.routing: 'api' diverts the Claude SDK ref through the API router. */
  routing?: () => string | undefined;
}

const PROVIDER_LABELS: Partial<Record<string, string>> = {
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  ollama: 'Ollama',
  xai: 'Grok',
  groq: 'Groq',
};

export function engineLabelFor(runtime: RuntimeId, provider: string): string {
  switch (runtime) {
    case 'claude-sdk': return 'the Claude SDK lane';
    case 'claude-cli': return 'the warm Claude lane';
    case 'codex-cli': return 'the Codex lane';
    case 'codex': return 'the Codex API lane';
    case 'ollama-native': return 'Ollama';
    case 'openai-compat': return PROVIDER_LABELS[provider] ?? provider;
    default: return String(runtime);
  }
}

/**
 * Resolve the lane a thread's next owner turn runs on. Returns null when
 * resolution fails (bad row, missing DB); callers keep today's behavior then.
 */
export function resolveCommandLane(
  threadId: string | undefined,
  deps: CommandLaneDeps = {},
): CommandLane | null {
  const resolveTurn = deps.resolveTurn ?? resolveModelForTurn;
  const routing = deps.routing ?? (() => getBytelightConfig().agent.routing);
  try {
    const { modelRef } = resolveTurn({ isAutonomous: false, threadId: threadId ?? '' });
    // Mirrors resolveRuntimeForRef: routing='api' sends the SDK ref through
    // the API router, which is not the SDK lane either.
    const viaApiRouter = modelRef.runtime === 'claude-sdk' && routing() === 'api';
    const runtime: RuntimeId = viaApiRouter ? 'openai-compat' : modelRef.runtime;
    return {
      runtime,
      provider: modelRef.provider,
      model: modelRef.model,
      engineLabel: viaApiRouter ? 'the API router' : engineLabelFor(runtime, modelRef.provider),
      sdk: runtime === 'claude-sdk',
      heartbeatSessionKey: runtime === 'claude-cli' ? SHARED_CLI_SESSION_KEY : null,
    };
  } catch (err) {
    console.warn('[Commands] Could not resolve the thread lane:', err);
    return null;
  }
}

/** The commands that only work on the Claude SDK lane today. */
export const SDK_ONLY_COMMANDS = new Set(['status', 'cost', 'mcp', 'compact', 'clear', 'subagents']);
/** Of those, the ones the warm Claude lane answers itself (all of them since Slice 3). */
export const WARM_LANE_COMMANDS = new Set(['status', 'cost', 'clear', 'compact', 'mcp', 'subagents']);

/** The honest line for an SDK-only command on another lane. */
export function notWiredMessage(command: string, lane: CommandLane): string {
  return `This thread runs on ${lane.engineLabel} (${lane.model}). /${command} isn't wired here yet.`;
}

// ---------------------------------------------------------------------------
// Slice 2: the levers the palette pulls on each lane
// ---------------------------------------------------------------------------

/** What the warm Claude lane's current transcript says, for /status and /cost. */
export interface LaneUsage {
  usage: SessionUsage;
  contextWindow: number;
}

/**
 * The house pieces the palette reaches for, gathered in one place so tests
 * can stub them. Defaults are the real ones.
 */
export interface LaneLevers {
  /** The turn a warm CLI lane is in right now, or null (heartbeatLaneTurn). */
  laneTurn: (key: string) => { threadId: string | null } | null;
  /** Whether the lane's session is running (isHeartbeatLaneWarm). */
  laneWarm: (key: string) => boolean;
  /** Ask the lane's session to recycle into a new conversation. */
  requestRestart: (key: string) => void;
  /** The lane's live transcript usage, the same read emitLaneGauge makes. */
  readUsage: (key: string) => Promise<LaneUsage | null>;
  /** The thread-scope model row, the same write PUT /companion-settings/thread makes. */
  writeThreadModel: (threadId: string, providerId: ProviderId, modelId: string) => void;
  /** MCP servers the warm Claude lane launches with (names and kinds only). */
  warmMcp: (key: string) => LaneMcpServer[];
  /** MCP servers the Codex lane's daemon launches with. */
  codexMcp: () => LaneMcpServer[];
  /** Helper presets the warm Claude lane's session can see. */
  warmPresets: (key: string) => HelperPreset[];
  /** The last helpers the warm lane sent, or null when there's no transcript. */
  recentHelpers: (key: string) => SentHelper[] | null;
}

export async function readLaneUsage(key: string): Promise<LaneUsage | null> {
  const file = latestTranscriptFile(key);
  if (!file) return null;
  const usage = await readSessionUsage(file.path, file.size, file.mtime);
  if (!usage) return null;
  const contextWindow = usage.model ? contextWindowFor(usage.model) : DEFAULT_CONTEXT_WINDOW_TOKENS;
  return { usage, contextWindow };
}

/** The companion the shared lane resolves for (resolveModelForTurn's default). */
export function sharedLaneCompanionId(): string {
  return getLocalBrainId();
}

export function writeThreadModelSetting(threadId: string, providerId: ProviderId, modelId: string): void {
  // Keep an effort already chosen for this thread; the route's default otherwise.
  const existing = getCompanionSetting({
    companionId: sharedLaneCompanionId(),
    tier: 'interactive',
    scope: 'thread',
    threadId,
  });
  upsertCompanionSetting({
    companionId: sharedLaneCompanionId(),
    tier: 'interactive',
    scope: 'thread',
    threadId,
    providerId,
    modelId,
    thinkingEffort: existing?.thinking_effort ?? ('auto' satisfies ThinkingEffort),
  });
}

export const defaultLaneLevers: LaneLevers = {
  laneTurn: (key) => heartbeatLaneTurn(key),
  laneWarm: (key) => isHeartbeatLaneWarm(key),
  requestRestart: (key) => getHeartbeatSession(key).requestRestart(),
  readUsage: readLaneUsage,
  writeThreadModel: writeThreadModelSetting,
  warmMcp: (key) => readWarmLaneMcp(key),
  codexMcp: () => readCodexLaneMcp(getBytelightConfig().agent.mcp_json_path),
  warmPresets: (key) => readPresets(presetDirsFor(warmLaneDir(key))),
  recentHelpers: (key) => recentHelpers(key),
};

export type WarmCompactionOutcome = 'compacted' | 'recycled';

/**
 * THE SEAM for a real compaction on the warm Claude lane.
 *
 * Today it recycles the session (the same lever as /clear) and says so. A
 * slash command given as the CLI's initial prompt IS run as a command (tested
 * out of band on 2.1.337: `claude '/compact'` in an empty folder answered
 * "Error: No messages to compact" without calling the model), so a resumed
 * relaunch whose prompt is /compact could compact for real. Not wired: the
 * lane's resume prompt is what starts its inbox loop, and whether that loop
 * survives a launch that only compacts has not been verified. Swap a verified
 * version in here and return 'compacted'.
 */
export function compactWarmLane(key: string, levers: Pick<LaneLevers, 'requestRestart'>): WarmCompactionOutcome {
  levers.requestRestart(key);
  return 'recycled';
}
