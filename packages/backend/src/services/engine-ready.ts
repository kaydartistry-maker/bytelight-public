// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Can the house's engine answer at all? Asked before the first hello, because
 * a signed-out engine otherwise just goes quiet for minutes.
 *
 * Only a definite no stops anything. Whatever this can't tell (an older CLI,
 * a slow machine) is allowed through, and the hello itself finds out.
 */
import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { getCodexAuthSnapshot } from './auth/codex-oauth.js';
import { stripChildEnv } from './heartbeat/supervisor.js';
import type { HelloTrouble } from './move-in.js';

export interface Ran { missing: boolean; stdout: string }

/** Run a CLI with fixed arguments. Never throws. */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<Ran> {
  // On Windows the CLIs are .cmd files, which Node only starts through a
  // shell; there a missing one can't be told apart, so it is never "missing".
  const win = process.platform === 'win32';
  return new Promise((resolve) => {
    execFile(cmd, args, { env, timeout: 10_000, shell: win }, (err, stdout) => {
      resolve({ missing: (err as NodeJS.ErrnoException | null)?.code === 'ENOENT', stdout: String(stdout ?? '') });
    });
  });
}

/** `claude auth status` prints JSON; only a plain `"loggedIn": false` is a no. */
export function claudeSignedOut(stdout: string): boolean {
  try { return (JSON.parse(stdout) as { loggedIn?: unknown }).loggedIn === false; } catch { return false; }
}

export interface EngineProbes {
  run: typeof run;
  codexSignedIn: () => Promise<boolean>;
  exists: (path: string) => boolean;
}

const probes: EngineProbes = {
  run,
  codexSignedIn: async () => (await getCodexAuthSnapshot()).loggedIn,
  exists: existsSync,
};

/** The reason this engine can't answer, or null when nothing says it can't. */
export async function engineTrouble(runtime: string, p: EngineProbes = probes): Promise<HelloTrouble | null> {
  if (runtime === 'claude-cli' || runtime === 'claude-sdk') {
    const cli = runtime === 'claude-cli';
    const r = await p.run('claude', ['auth', 'status'], cli ? stripChildEnv(process.env) : process.env);
    // The SDK lane carries its own copy of Claude Code, so it can do without.
    if (r.missing) return cli ? 'claude_missing' : null;
    return claudeSignedOut(r.stdout) ? 'claude_signed_out' : null;
  }
  if (runtime === 'codex-cli' || runtime === 'codex') {
    if (runtime === 'codex-cli' && (await p.run(process.env.CODEX_BIN || 'codex', ['--version'], process.env)).missing) return 'codex_missing';
    return (await p.codexSignedIn()) ? null : 'codex_signed_out';
  }
  if (runtime === 'antigravity-cli') {
    return p.exists(process.env.ANTIGRAVITY_CLI_PATH || `${process.env.HOME}/.local/bin/agy`) ? null : 'gemini_missing';
  }
  return null;
}

/** What to call a failure that only showed up once the engine was asked. */
export function troubleFrom(runtime: string, message: string): HelloTrouble {
  const signedOut = /not logged in|please run \/login|log ?in|oauth|auth required|unauthori[sz]ed|\b401\b/i.test(message);
  if (runtime.startsWith('claude') && signedOut) return 'claude_signed_out';
  if (runtime.startsWith('codex') && signedOut) return 'codex_signed_out';
  if (runtime === 'openai-compat' || runtime === 'ollama-native') return 'api_trouble';
  return 'other';
}

/** An engine's own error, safe to show: anything shaped like a key is taken out. */
export function safeDetail(message: string): string {
  return message
    .replace(/^\[(Agent error: )?|\]$/g, '')
    .replace(/\b(sk|gsk|xai|hf|key|pk|AIza)[-_A-Za-z0-9*]{8,}/g, '…')
    .replace(/(bearer\s+)\S+/gi, '$1…')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '…')
    .slice(0, 300);
}
