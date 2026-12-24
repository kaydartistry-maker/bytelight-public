// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Read-aloud and the ElevenLabs balance never wait on a hung provider for
 * undici's ~5-minute default: each call carries its own timeout signal.
 */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.ELEVENLABS_API_KEY = 'test-key';
process.env.ELEVENLABS_VOICE_ID = 'test-voice';

const { VoiceService } = await import('./voice.js');

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe('VoiceService provider timeouts', () => {
  it('read-aloud sends a timeout signal with the ElevenLabs call', async () => {
    const signals: Array<AbortSignal | undefined> = [];
    globalThis.fetch = (async (_url: unknown, init: { signal?: AbortSignal }) => {
      signals.push(init.signal);
      const buf = Buffer.from('mp3');
      return { ok: true, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) } as unknown as Response;
    }) as typeof fetch;
    await new VoiceService().generateTTS('hey princess');
    assert.equal(signals.length, 1);
    assert.ok(signals[0] instanceof AbortSignal, 'the ElevenLabs call carries a timeout signal');
    assert.equal(signals[0]!.aborted, false);
  });

  it('the balance check carries a timeout signal too', async () => {
    let seen: AbortSignal | undefined;
    globalThis.fetch = (async (_url: unknown, init: { signal?: AbortSignal }) => {
      seen = init.signal;
      return { ok: true, json: async () => ({ character_count: 1, character_limit: 2 }) } as unknown as Response;
    }) as typeof fetch;
    const svc = new VoiceService();
    await svc.getElevenLabsUsage().catch(() => {});
    assert.ok(seen instanceof AbortSignal);
  });
});
