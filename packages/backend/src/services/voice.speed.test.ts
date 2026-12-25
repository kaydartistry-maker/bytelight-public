import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// Same setup as voice.chunking.test.ts: env stands in for the vault.
process.env.ELEVENLABS_API_KEY = 'test-key';
process.env.ELEVENLABS_VOICE_ID = 'test-voice';

const { VoiceService } = await import('./voice.js');

type Call = { url: string; body: { text: string; model_id: string } };

function streamOf(parts: string[], gapMs = 0): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const part of parts) {
        if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
        controller.enqueue(new TextEncoder().encode(part));
      }
      controller.close();
    },
  });
}

describe('voice speed: models, streaming and side-by-side voices', () => {
  const realFetch = globalThis.fetch;
  let calls: Call[] = [];
  let inFlight = 0;
  let mostInFlight = 0;
  let respond: (call: Call) => Response | Promise<Response>;

  beforeEach(() => {
    calls = [];
    inFlight = 0;
    mostInFlight = 0;
    respond = () => new Response(streamOf(['aa', 'bb']), { status: 200 });
    globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
      const call: Call = { url: String(url), body: JSON.parse(init?.body || '{}') };
      calls.push(call);
      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      try {
        await new Promise((r) => setTimeout(r, 15));
        return await respond(call);
      } finally {
        inFlight -= 1;
      }
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('a voice note keeps the expressive model and its audio tags', async () => {
    const service = new VoiceService();
    await service.generateTTS('[whispers] hello there');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.model_id, 'eleven_v3');
    assert.equal(calls[0].body.text, '[whispers] hello there');
    assert.ok(!calls[0].url.includes('/stream'), 'a plain note uses the plain endpoint');
  });

  it('read-aloud uses the fast model and never speaks a tag out loud', async () => {
    const service = new VoiceService();
    await service.generateTTS('[whispers] hello there\n-# under my breath', undefined, undefined, { purpose: 'read_aloud' });
    assert.equal(calls[0].body.model_id, 'eleven_flash_v2_5');
    assert.ok(!calls[0].body.text.includes('['), `tags left in: ${calls[0].body.text}`);
    assert.ok(!calls[0].body.text.includes('-#'));
    assert.ok(calls[0].body.text.includes('hello there'));
    assert.ok(calls[0].body.text.includes('under my breath'));
  });

  it('hands audio over piece by piece while the rest is still arriving', async () => {
    const service = new VoiceService();
    respond = () => new Response(streamOf(['one', 'two', 'three'], 10), { status: 200 });
    const seen: string[] = [];
    const whole = await service.generateTTS('hello', undefined, undefined, {
      onChunk: (chunk) => seen.push(chunk.toString()),
    });
    assert.ok(calls[0].url.endsWith('/test-voice/stream'), calls[0].url);
    assert.deepEqual(seen, ['one', 'two', 'three']);
    assert.equal(whole.toString(), 'onetwothree');
  });

  it('falls back to the plain endpoint when the stream is refused before any sound', async () => {
    const service = new VoiceService();
    respond = (call) => call.url.includes('/stream')
      ? new Response('no streaming for you', { status: 400 })
      : new Response(streamOf(['whole']), { status: 200 });
    const seen: string[] = [];
    const whole = await service.generateTTS('hello', undefined, undefined, {
      onChunk: (chunk) => seen.push(chunk.toString()),
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(seen, ['whole']);
    assert.equal(whole.toString(), 'whole');
  });

  it('makes two voices at the same time and keeps them in speaking order', async () => {
    const service = new VoiceService();
    const stitch = (VoiceService as unknown as { stitchMp3sWithFfmpeg: (b: Buffer[]) => Promise<Buffer> });
    const realStitch = stitch.stitchMp3sWithFfmpeg;
    stitch.stitchMp3sWithFfmpeg = async (buffers) => Buffer.concat(buffers);
    try {
      respond = (call) => new Response(streamOf([`<${call.body.text}>`]), { status: 200 });
      const out = await service.generateMultiVoiceMp3([
        { voiceId: 'v1', text: 'first' },
        { voiceId: 'v2', text: 'second' },
        { voiceId: 'v1', text: 'third' },
      ]);
      assert.equal(out.toString(), '<first><second><third>');
      assert.ok(mostInFlight >= 2, `only ${mostInFlight} request at a time`);
      assert.ok(mostInFlight <= 3, `${mostInFlight} at once is past the cap`);
    } finally {
      stitch.stitchMp3sWithFfmpeg = realStitch;
    }
  });
});
