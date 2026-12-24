// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The phone's outbox (F16): a message sent with no signal is kept on the
// phone, survives the app closing, goes out on reconnect, and leaves only on
// the house's receipt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OUTBOX_MAX_AGE_MS, OUTBOX_STORAGE_KEY, readOutbox, stamp, upsertPending, wireFrame } from './outbox';
import { pendingLabel, visiblePendingSends } from '../lib/pending-sends';

// ── A pretend phone: storage that outlives "the app", a window, a socket ──
const disk = new Map<string, string>();
const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { disk.set(k, v); }, removeItem: (k: string) => { disk.delete(k); } };
// What the phone had saved before Android closed the app: one message, an hour old.
disk.set(OUTBOX_STORAGE_KEY, JSON.stringify([
  { type: 'message', threadId: 'room', content: 'typed on the plane', contentType: 'text', clientId: 'saved-1', queuedAt: Date.now() - 3600e3 },
  { type: 'message', threadId: 'room', content: 'too old to send now', contentType: 'text', clientId: 'stale', queuedAt: Date.now() - OUTBOX_MAX_AGE_MS - 1 },
]));
const g = globalThis as Record<string, unknown>;
g.localStorage = storage;
g.document = { cookie: '', hidden: false, addEventListener() {}, removeEventListener() {} };
g.window = { location: { protocol: 'https:', host: 'house' }, addEventListener() {}, removeEventListener() {} };
class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  static last: FakeSocket | null = null;
  readyState = FakeSocket.CONNECTING;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.last = this; }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = FakeSocket.CLOSED; }
  open() { this.readyState = FakeSocket.OPEN; this.onopen?.(); }
  receive(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}
g.WebSocket = FakeSocket;

const { sendUserMessageToThread, connect, disconnect } = await import('./socket');
const { getState } = await import('./store');
const saved = () => JSON.parse(disk.get(OUTBOX_STORAGE_KEY) ?? '[]') as Array<{ clientId: string }>;

test('what was saved before the app closed is waiting, and a day-old message is dropped', () => {
  assert.deepEqual(getState().pendingSends.map((p) => p.clientId), ['saved-1']);
});

test('a message sent with no signal is saved on the phone with a clientId', () => {
  sendUserMessageToThread('room', 'no bars here');
  const ids = saved().map((m) => m.clientId);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], 'saved-1');
  assert.ok(ids[1] && ids[1] !== 'saved-1');
  assert.equal(getState().pendingSends.length, 2);
});

test('on reconnect both go out with their clientIds, and each leaves only on its receipt', () => {
  connect();
  const sock = FakeSocket.last!;
  sock.open();
  const sentMessages = sock.sent.filter((f) => f.type === 'message');
  assert.deepEqual(sentMessages.map((f) => f.content), ['typed on the plane', 'no bars here']);
  assert.ok(sentMessages.every((f) => typeof f.clientId === 'string' && !('queuedAt' in f)));

  sock.receive({ type: 'message_ack', clientId: 'saved-1', messageId: 'm1', threadId: 'room', status: 'duplicate' });
  assert.equal(saved().length, 1, 'the other is still waiting');
  sock.receive({ type: 'message_ack', clientId: sentMessages[1].clientId, messageId: 'm2', threadId: 'room', status: 'accepted' });
  assert.equal(disk.has(OUTBOX_STORAGE_KEY), false);
  assert.deepEqual(getState().pendingSends, []);
});

test('a send on a live socket is still kept until the house receipts it', () => {
  const sock = FakeSocket.last!;
  sendUserMessageToThread('room', 'online now');
  const frame = sock.sent.at(-1);
  assert.equal(frame.content, 'online now');
  assert.equal(saved().length, 1);
  sock.receive({ type: 'message_ack', clientId: frame.clientId, messageId: 'm3', threadId: 'room', status: 'accepted' });
  assert.equal(saved().length, 0);
});

test('a send the house refuses outright leaves the outbox', () => {
  const sock = FakeSocket.last!;
  sendUserMessageToThread('treehouse', 'hello?');
  const frame = sock.sent.at(-1);
  sock.receive({ type: 'error', code: 'treehouse_read_only', message: 'The Treehouse is read-only', clientId: frame.clientId });
  assert.equal(saved().length, 0);
  disconnect();
});

test('helpers: a resend keeps its clientId; the wire frame has no queue time', () => {
  const a = stamp({ type: 'message', threadId: 't', content: 'x', contentType: 'text' }, () => 'id-1', 5);
  const again = stamp({ ...wireFrame(a) }, () => 'id-2', 9);
  assert.equal(again.clientId, 'id-1');
  assert.deepEqual(upsertPending([a], again), [again]);
  assert.deepEqual(readOutbox(undefined), []);
});

test('"Sending…" shows only for a send that is slow or offline, in its own room', () => {
  const p = [{ clientId: 'a', threadId: 'room', content: 'hi', contentType: 'text', queuedAt: 1000 }];
  assert.deepEqual(visiblePendingSends(p, 'room', true, 1200), [], 'a healthy send shows nothing');
  assert.equal(visiblePendingSends(p, 'room', true, 3000).length, 1);
  assert.equal(visiblePendingSends(p, 'room', false, 1001).length, 1, 'offline shows at once');
  assert.deepEqual(visiblePendingSends(p, 'other', false, 5000), []);
  assert.equal(pendingLabel({ content: '/files/x.png', contentType: 'image' }), 'Picture');
});
