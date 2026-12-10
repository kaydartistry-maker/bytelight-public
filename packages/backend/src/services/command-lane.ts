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

import type { ProviderId, RuntimeId } from '@bytelight/shared';
import { resolveModelForTurn, type ResolveModelForTurnInput, type ResolvedModelForTurn } from './agent/model-resolution.js';
import { getBytelightConfig } from '../config.js';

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

/** The honest line for an SDK-only command on another lane. */
export function notWiredMessage(command: string, lane: CommandLane): string {
  return `This thread runs on ${lane.engineLabel} (${lane.model}). /${command} isn't wired here yet.`;
}
