// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Astra through the Codex CLI's ChatGPT sign-in, against a stand-in Codex that
// speaks the app-server's lines (their shapes were checked with Codex 0.180.0).
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'astra-cli-'));
process.env.BYTELIGHT_SECRETS_KEY_FILE = join(tmpRoot, 'secrets.key');
process.env.CODEX_CLI_AUTH_PATH = join(tmpRoot, 'auth.json');
process.env.CODEX_BIN = join(tmpRoot, 'codex');
process.env.FAKE_CODEX = join(tmpRoot, 'mode');
delete process.env.OPENAI_LISTENING_KEY;
const LOG = `${process.env.FAKE_CODEX}.log`;

writeFileSync(process.env.CODEX_BIN, `#!${process.execPath}
const fs = require('node:fs');
const mode = fs.readFileSync(process.env.FAKE_CODEX, 'utf8');
const say = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, error } = JSON.parse(line);
  const sound = params?.input?.find((part) => part.type === 'localAudio');
  fs.appendFileSync(process.env.FAKE_CODEX + '.log', JSON.stringify({ pid: process.pid, id, method, params, error, sound: sound && fs.readFileSync(sound.path, 'utf8') }) + '\\n');
  if (mode === 'mute' || (mode === 'stuck' && method === 'thread/start')) return;
  if (method === 'model/list') say({ id, result: { data: [{ model: 'gpt-6.3-astra', inputModalities: mode === 'old' ? ['text', 'image'] : ['text', 'image', 'audio'] }] } });
  else if (method === 'config/read') say({ id, result: { config: { mcp_servers: { house: { command: 'x' } } } } });
  else if (method === 'thread/start') say({ id, result: { thread: { id: 't1' } } });
  else if (method === 'turn/start') {
    say({ id, result: { turn: { id: 'u1' } } });
    if (mode === 'silent') return;
    if (mode === 'dies') process.exit(1);
    if (mode === 'reaches') { say({ id: 99, method: 'item/commandExecution/requestApproval', params: { threadId: 't1' } }); say({ method: 'item/started', params: { threadId: 't1', item: { type: 'commandExecution' } } }); return; }
    if (mode !== 'refused') say({ method: 'item/completed', params: { threadId: 't1', item: { type: 'agentMessage', text: 'A quick giggle near the end, warm.' } } });
    say({ method: 'thread/tokenUsage/updated', params: { threadId: 't1', tokenUsage: { total: { inputTokens: 900, outputTokens: 20 } } } });
    say({ method: 'turn/completed', params: { threadId: 't1', turn: mode === 'refused' ? { status: 'failed', error: { message: 'Audio input is not supported by this model.' } } : { status: 'completed' } } });
  } else if (id !== undefined && method) say({ id, result: {} });
});
`);
chmodSync(process.env.CODEX_BIN, 0o755);

const { getDb, initDb } = await import('./db.js');
initDb(':memory:');
const { closeListener, hearThroughCodex, warmListener } = await import('./astra-cli.js');
const { astraOn, astraStatus, ASTRA_SECRET, howItSounded, setAstra } = await import('./astra-ear.js');
const { deleteSecret, setSecret } = await import('./secrets.js');

const signIn = () => {
  const claims = Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url'); // long run out: Codex renews its own
  writeFileSync(process.env.CODEX_CLI_AUTH_PATH!, JSON.stringify({ tokens: { access_token: `a.${claims}.b` } }));
};
const codexIs = (mode: string) => { closeListener(); writeFileSync(process.env.FAKE_CODEX!, mode); rmSync(LOG, { force: true }); };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asked = (): any[] => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const noKeyUsed = (async () => assert.fail('it went to the paid API')) as unknown as typeof fetch;
const hear = () => howItSounded(Buffer.from('a recording'), 'audio/webm;codecs=opus', noKeyUsed);

beforeEach(() => { signIn(); setAstra(true); });
afterEach(() => { closeListener(); });
// The listener never holds a process open, so the test has to.
const awake = setInterval(() => {}, 1_000);
after(() => { clearInterval(awake); rmSync(tmpRoot, { recursive: true, force: true }); });

describe('Astra through the ChatGPT sign-in', () => {
  it('needs no key, and a saved key is left alone', async () => {
    codexIs('hears');
    assert.deepEqual(astraStatus(), { on: true, through: 'chatgpt', trouble: null });
    setSecret(ASTRA_SECRET, 'sk-test');
    assert.equal(await hear(), 'A quick giggle near the end, warm.');
    deleteSecret(ASTRA_SECRET);
    const row = getDb().prepare("SELECT cost_usd, provider, input_tokens FROM usage_events WHERE runtime = 'astra-ear'").get();
    assert.deepEqual({ ...(row as object) }, { cost_usd: 0, provider: 'codex-cli', input_tokens: 900 });
  });

  it('gives Codex the sound as it came, with nothing to act with, and keeps none of it', async () => {
    codexIs('hears');
    await hear();
    await hear();
    const log = asked();
    assert.equal(new Set(log.map((l) => l.pid)).size, 1, 'one listener stays warm');
    const thread = log.find((l) => l.method === 'thread/start').params;
    assert.deepEqual([thread.model, thread.ephemeral, thread.sandbox, thread.approvalPolicy], ['gpt-6.3-astra', true, 'read-only', 'never']);
    assert.deepEqual(thread.config.mcp_servers, { house: { enabled: false } });
    const turns = log.filter((l) => l.method === 'turn/start');
    assert.equal(turns.length, 2);
    assert.equal(turns[0].sound, 'a recording');
    assert.match(turns[0].params.input[0].path, /\.webm$/);
    assert.match(turns[0].params.input[1].text, /giggle/);
    for (const turn of turns) assert.equal(existsSync(turn.params.input[0].path), false);
  });

  it('says why when it can’t, and starts again after Codex stops', async () => {
    for (const [mode, why] of [['old', /codex update/], ['refused', /isn’t letting Astra hear/], ['dies', /could not be reached/], ['reaches', /could not be reached/]] as Array<[string, RegExp]>) {
      codexIs(mode);
      assert.equal(await hear(), null, mode);
      assert.match(astraStatus().trouble ?? '', why);
    }
    await new Promise((r) => { setTimeout(r, 100); });
    assert.ok(asked().some((l) => l.id === 99 && l.error), 'what it reached for was not approved');
    assert.ok(asked().some((l) => l.method === 'turn/interrupt'));
    codexIs('dies');
    await hear();
    writeFileSync(process.env.FAKE_CODEX!, 'hears');
    assert.equal(await hear(), 'A quick giggle near the end, warm.');
    assert.equal(astraStatus().trouble, null);
  });

  it('stops a turn that takes too long', async () => {
    codexIs('silent');
    await assert.rejects(hearThroughCodex(Buffer.from('x'), 'audio/webm', 'gpt-6.3-astra', 'how?', AbortSignal.timeout(400)), { name: 'TimeoutError' });
    await new Promise((r) => { setTimeout(r, 100); });
    assert.ok(asked().some((l) => l.method === 'turn/interrupt'));
  });

  it('gives up in time on a Codex that starts and never answers', async () => {
    for (const mode of ['mute', 'stuck']) {
      codexIs(mode);
      const startedAt = Date.now();
      await assert.rejects(hearThroughCodex(Buffer.from('x'), 'audio/webm', 'gpt-6.3-astra', 'how?', AbortSignal.timeout(500)), { name: 'TimeoutError' }, mode);
      assert.ok(Date.now() - startedAt < 3_000, mode);
    }
  });

  it('doesn’t start a Codex that couldn’t get ready over and over, until the switch is flipped', async () => {
    codexIs('old');
    for (let i = 0; i < 4; i++) {
      warmListener('gpt-6.3-astra');
      assert.equal(await hear(), null);
      assert.match(astraStatus().trouble ?? '', /codex update/);
    }
    assert.equal(new Set(asked().map((l) => l.pid)).size, 1);
    writeFileSync(process.env.FAKE_CODEX!, 'hears');
    setAstra(true);
    assert.equal(await hear(), 'A quick giggle near the end, warm.');
  });

  it('deletes what a killed house left behind, and nothing newer', async () => {
    const left = mkdtempSync(join(tmpdir(), 'bytelight-listening-'));
    const fresh = mkdtempSync(join(tmpdir(), 'bytelight-listening-'));
    writeFileSync(join(left, 'a.webm'), 'sound');
    const long = new Date(Date.now() - 2 * 60 * 60_000);
    utimesSync(left, long, long);
    codexIs('hears');
    await hear();
    assert.equal(existsSync(left), false);
    assert.equal(existsSync(fresh), true);
    rmSync(fresh, { recursive: true, force: true });
  });

  it('without the sign-in, a key is the way in, and with neither it is off', () => {
    rmSync(process.env.CODEX_CLI_AUTH_PATH!);
    assert.equal(astraOn(), false);
    assert.equal(astraStatus().through, null);
    setSecret(ASTRA_SECRET, 'sk-test');
    assert.equal(astraStatus().through, 'key');
    deleteSecret(ASTRA_SECRET);
  });
});
