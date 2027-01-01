// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The optional second listener: OpenAI's Astra hears a call's turn and says in
// one line how it sounded. It only listens; everyone keeps their own engine and
// voice. It goes through the Codex CLI's ChatGPT sign-in, and a house without
// one can use an OpenAI key. With neither, calls go on without it. On until the
// owner turns it off, and the call screen says the sound leaves the house.
import crypto from 'node:crypto';
import { AstraTrouble, closeListener, hearThroughCodex, warmListener } from './astra-cli.js';
import { codexCliSignedIn } from './auth/codex-oauth.js';
import { getConfig, recordUsageEvent, setConfig } from './db.js';
import { getSecret } from './secrets.js';

export const ASTRA_CONFIG_KEY = 'voice.astra';
export const ASTRA_SECRET = 'openai_listening_key';
const RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MODEL = 'gpt-6.3-astra';
/** Dollars per token, from OpenAI's model page on Dec 31 2026. */
const COST = { in: 8 / 1_000_000, out: 40 / 1_000_000 };
const TIMEOUT_MS = 10_000;
const LONGEST_LINE = 240;
const QUESTION = 'In one line of at most 30 words, say how this person sounds. First name any giggle, laugh, sigh or whisper, however quick, and roughly where it comes. '
  + 'Then the mood, and what stands out in the voice: a lilt, stretched words, pauses, teasing, sarcasm, tiredness. '
  + 'Go only by the voice, never by what the words mean, and do not repeat the words. If nothing stands out, answer exactly: plain';

/** Until the owner says otherwise. */
const ON_BY_DEFAULT = true;

let trouble: string | null = null;

/** The way in: the ChatGPT sign-in when there is one, a key only when there isn't. */
function wayIn(): 'chatgpt' | 'key' | null {
  return codexCliSignedIn() ? 'chatgpt' : getSecret(ASTRA_SECRET) ? 'key' : null;
}

function switchedOn(): boolean {
  const saved = getConfig(ASTRA_CONFIG_KEY);
  return saved === null || saved === undefined ? ON_BY_DEFAULT : saved === 'on';
}

export function astraOn(): boolean {
  try {
    return switchedOn() && wayIn() !== null;
  } catch {
    return false; // no database in isolated service tests
  }
}

export function astraStatus(): { on: boolean; through: 'chatgpt' | 'key' | null; trouble: string | null } {
  return { on: switchedOn(), through: wayIn(), trouble };
}

/** Gets ready to listen while the first words are still being said. */
export function warmAstra(): void {
  if (astraOn() && wayIn() === 'chatgpt') warmListener(MODEL);
}

export function setAstra(on: boolean): void {
  setConfig(ASTRA_CONFIG_KEY, on ? 'on' : 'off');
  trouble = null;
  closeListener(); // off lets it go, and on again tries afresh
}

/** One plain line, or null. It ends up in front of a companion, so it can't bring its own brackets or lines. */
export function plainLine(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const line = text.replace(/[\s[\]<>{}]+/g, ' ').trim().replace(/^["'“]+|["'”]+$/g, '').slice(0, LONGEST_LINE).trim();
  return line && !/^plain\W*$/i.test(line) ? line : null;
}

interface AstraAnswer {
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

function keepCost(usage: AstraAnswer['usage'], durationMs: number, through: 'chatgpt' | 'key'): void {
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  if (inputTokens + outputTokens === 0) return;
  try {
    recordUsageEvent({
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), mode: 'interactive', model: MODEL,
      inputTokens, outputTokens, durationMs,
      costUsd: through === 'key' ? inputTokens * COST.in + outputTokens * COST.out : 0, // the plan pays
      provider: through === 'key' ? 'openai' : 'codex-cli', runtime: 'astra-ear',
    });
  } catch (err) {
    console.warn('[Astra] could not record what it cost:', err instanceof Error ? err.message : err);
  }
}

async function throughChatGpt(audio: Buffer, type: string, startedAt: number): Promise<string | null> {
  try {
    const { text, inputTokens, outputTokens } = await hearThroughCodex(audio, type, MODEL, QUESTION, AbortSignal.timeout(TIMEOUT_MS));
    keepCost({ input_tokens: inputTokens, output_tokens: outputTokens }, Date.now() - startedAt, 'chatgpt');
    trouble = null;
    console.log(`[Astra] listened through Codex in ${Date.now() - startedAt}ms`);
    return plainLine(text);
  } catch (err) {
    trouble = err instanceof AstraTrouble ? err.message
      : err instanceof Error && err.name === 'TimeoutError' ? 'Astra took too long to answer.' : 'Astra could not be reached through Codex.';
    console.warn(`[Astra] ${err instanceof Error ? err.message : String(err)}; the words go through without it`);
    return null;
  }
}

/** How a turn sounded. Never throws; null when it is off, plain, late or broken. */
export async function howItSounded(audio: Buffer, mimeType: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (!astraOn()) return null;
  const startedAt = Date.now();
  const type = mimeType.split(';')[0].trim() || 'audio/webm';
  if (wayIn() === 'chatgpt') return throughChatGpt(audio, type, startedAt);
  try {
    const response = await fetchImpl(RESPONSES_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getSecret(ASTRA_SECRET)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        store: false,
        reasoning: { effort: 'low' },
        max_output_tokens: 400,
        input: [{ role: 'user', content: [
          { type: 'input_audio', audio_url: `data:${type};base64,${audio.toString('base64')}` },
          { type: 'input_text', text: QUESTION },
        ] }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      trouble = response.status === 401 || response.status === 403 ? 'OpenAI turned the key down.'
        : response.status === 429 ? 'OpenAI says this key is out of credit or over its limit.'
          : `OpenAI answered with an error (${response.status}).`;
      console.warn(`[Astra] ${response.status}: ${detail}`);
      return null;
    }
    const answer = await response.json() as AstraAnswer;
    keepCost(answer.usage, Date.now() - startedAt, 'key');
    trouble = null;
    console.log(`[Astra] listened in ${Date.now() - startedAt}ms`);
    return plainLine((answer.output ?? []).flatMap((item) => item.content ?? []).filter((part) => part.type === 'output_text').map((part) => part.text ?? '').join(' '));
  } catch (err) {
    trouble = err instanceof Error && err.name === 'TimeoutError' ? 'OpenAI took too long to answer.' : 'OpenAI could not be reached.';
    console.warn(`[Astra] ${err instanceof Error ? err.message : String(err)}; the words go through without it`);
    return null;
  }
}
