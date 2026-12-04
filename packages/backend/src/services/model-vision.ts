// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Can this router-lane model take a picture? Asked before a tool's pictures
// (discord_read_messages) are sent as an image message on the OpenRouter and
// Ollama lanes: a text-only model answers an image part with a 400, and the
// whole turn would fail over a picture it could never have seen.
//
// The house has no per-model vision flag for these lanes: the model manifest
// (packages/shared model-manifest.ts) lists Claude and Codex models only, and
// runtimes/index.ts marks the whole ApiRouter lane vision:true. So it asks
// the provider, the narrowest place that knows:
//   - OpenRouter: the public model list, architecture.input_modalities;
//   - Ollama: /api/show, capabilities includes "vision".
// Answers are cached. A provider that cannot be asked counts as text-only
// (a picture left out, with a note, beats a failed turn). Other providers
// (OpenAI, xAI, Groq, Hugging Face) keep today's behaviour unless the
// manifest says otherwise.

import { findModelByRef } from '@bytelight/shared';

export interface VisionProbeConfig {
  ollama?: { base_url?: string; api_key?: string };
}

const KNOWN_TTL_MS = 6 * 60 * 60 * 1000;
const FAILED_TTL_MS = 5 * 60 * 1000;
const PROBE_TIMEOUT_MS = 5_000;

interface CacheEntry { ok: boolean; until: number }
const cache = new Map<string, CacheEntry>();
let openRouterList: { at: number; byId: Map<string, string[]> } | null = null;

/** Forget every answer (tests). */
export function resetModelVisionCache(): void {
  cache.clear();
  openRouterList = null;
}

function manifestVision(provider: string, model: string): boolean | undefined {
  try {
    return findModelByRef(`${provider}/${model}`)?.capabilities.vision;
  } catch {
    return undefined;
  }
}

async function openRouterModalities(model: string, fetchImpl: typeof fetch, now: number): Promise<string[] | undefined> {
  if (!openRouterList || now - openRouterList.at > KNOWN_TTL_MS) {
    const res = await fetchImpl('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { data?: Array<{ id?: string; architecture?: { input_modalities?: unknown } }> };
    const byId = new Map<string, string[]>();
    for (const m of body.data ?? []) {
      if (typeof m.id !== 'string') continue;
      const mods = Array.isArray(m.architecture?.input_modalities) ? m.architecture!.input_modalities as unknown[] : [];
      byId.set(m.id, mods.filter((x): x is string => typeof x === 'string'));
    }
    openRouterList = { at: now, byId };
  }
  return openRouterList.byId.get(model);
}

async function ollamaCapabilities(model: string, config: VisionProbeConfig, fetchImpl: typeof fetch): Promise<string[]> {
  const base = config.ollama?.base_url;
  if (!base) throw new Error('no Ollama address');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.ollama?.api_key) headers.Authorization = `Bearer ${config.ollama.api_key}`;
  const res = await fetchImpl(`${base.replace(/\/+$/, '')}/api/show`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model }),
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json() as { capabilities?: unknown };
  return Array.isArray(body.capabilities) ? body.capabilities.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * True when `model` on `provider` reads pictures. Never throws.
 */
export async function modelTakesPictures(
  provider: string,
  model: string,
  config: VisionProbeConfig = {},
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const fromManifest = manifestVision(provider, model);
  if (fromManifest !== undefined) return fromManifest;
  if (provider !== 'openrouter' && provider !== 'ollama') return true;

  const key = `${provider}|${model}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.ok;

  let ok = false;
  let ttl = KNOWN_TTL_MS;
  try {
    if (provider === 'openrouter') {
      const mods = await openRouterModalities(model, fetchImpl, now);
      ok = mods?.includes('image') ?? false;
    } else {
      ok = (await ollamaCapabilities(model, config, fetchImpl)).includes('vision');
    }
  } catch (err) {
    console.warn(`[Router] Could not ask whether ${provider}/${model} reads pictures; sending text only: ${(err as Error).message}`);
    ok = false;
    ttl = FAILED_TTL_MS;
  }
  cache.set(key, { ok, until: now + ttl });
  return ok;
}
