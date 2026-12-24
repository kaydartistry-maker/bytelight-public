// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * OpenArt's door key, shared by every room that talks to OpenArt.
 *
 * OpenArt is OAuth-logged-in at the Codex level (`codex mcp login openart`);
 * the pass lives in ~/.codex/.credentials.json next to a refresh key. The
 * Studio has always renewed the pass in place when it runs out. The chat
 * tools (the managed "OpenArt" MCP row) use the same pass, so both rooms go
 * through here. Renewals are single-flight: OpenArt may rotate the refresh
 * key on each use, and two renewals racing would spend the same key twice.
 */

import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getConfig } from './db.js';

export class OpenArtAuthError extends Error {}

interface OpenArtCredEntry {
  server_url: string;
  client_id: string;
  access_token: string;
  expires_at: number;
  refresh_token: string;
}

const OPENART_HOST = 'mcp.openart.ai';

function codexHome(): string {
  return getConfig('image_gen.codex_home') || process.env.CODEX_HOME || join(homedir(), '.codex');
}

/** True when a managed MCP url points at OpenArt (which signs in through Codex, not a static key). */
export function isOpenArtMcpUrl(url: string): boolean {
  try {
    return new URL(url).hostname === OPENART_HOST;
  } catch {
    return false;
  }
}

let renewing: Promise<{ url: string; token: string }> | null = null;

/**
 * Load the OpenArt bearer pass, renewing it when fewer than `minValidMs`
 * remain. Chat turns ask for more headroom than one Studio call because a
 * chat session can hold the header for a whole turn.
 */
export async function openartAuth(minValidMs = 60_000): Promise<{ url: string; token: string }> {
  const credFile = join(codexHome(), '.credentials.json');
  let creds: Record<string, OpenArtCredEntry>;
  try {
    creds = JSON.parse(await fs.readFile(credFile, 'utf8'));
  } catch {
    throw new OpenArtAuthError('OpenArt is not logged in — run `codex mcp login openart` first.');
  }
  const key = Object.keys(creds).find((k) => k.startsWith('openart|'));
  if (!key) throw new OpenArtAuthError('OpenArt is not logged in — run `codex mcp login openart` first.');
  const entry = creds[key];
  if (Number(entry.expires_at) >= Date.now() + minValidMs) {
    return { url: entry.server_url || `https://${OPENART_HOST}/mcp`, token: entry.access_token };
  }
  if (!renewing) {
    renewing = renew(credFile, key).finally(() => { renewing = null; });
  }
  return renewing;
}

async function renew(credFile: string, key: string): Promise<{ url: string; token: string }> {
  // Re-read inside the single flight so a renewal Codex just wrote is used, not re-spent.
  const creds: Record<string, OpenArtCredEntry> = JSON.parse(await fs.readFile(credFile, 'utf8'));
  const entry = creds[key];
  if (!entry) throw new OpenArtAuthError('OpenArt is not logged in — run `codex mcp login openart` first.');
  const resp = await fetch('https://openart.ai/suite/api/auth/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: entry.refresh_token,
      client_id: entry.client_id,
    }).toString(),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) {
    throw new OpenArtAuthError(`OpenArt token refresh failed (${resp.status}) — re-run \`codex mcp login openart\`.`);
  }
  const t = await resp.json() as { access_token: string; refresh_token?: string; expires_in?: number };
  entry.access_token = t.access_token;
  if (t.refresh_token) entry.refresh_token = t.refresh_token;
  entry.expires_at = Date.now() + (t.expires_in ? t.expires_in * 1000 : 3600_000);
  creds[key] = entry;
  await fs.writeFile(credFile, JSON.stringify(creds, null, 2));
  return { url: entry.server_url || `https://${OPENART_HOST}/mcp`, token: entry.access_token };
}

/**
 * The bearer key for a managed MCP row: its stored key, or for OpenArt the
 * Codex pass. Null when there is none (the server is called without auth).
 */
export async function managedServerKey(url: string, apiKey: string | null, minValidMs?: number): Promise<string | null> {
  if (apiKey) return apiKey;
  if (!isOpenArtMcpUrl(url)) return null;
  try {
    return (await openartAuth(minValidMs)).token;
  } catch (err) {
    console.warn('[openart-auth]', err instanceof Error ? err.message : err);
    return null;
  }
}
