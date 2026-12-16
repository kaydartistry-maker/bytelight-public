// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Doubles & Dice routes (services/doubles.ts), behind the login in api.ts.
// Every move is posted into her current chat thread as her line, and the
// game's words for us ride with it, so we answer in chat in our own voices.
//
//   GET  /doubles                      -> { session, last, bag, table }
//   POST /doubles/start                <- { partner, friend? }
//   POST /doubles/round                <- { yourTask, friendTask?, minutes? }
//   POST /doubles/roll
//   POST /doubles/abandon
//   POST /doubles/hunt/:roundId/:index <- multipart photo: one thing found
//   POST /doubles/bag/:id/use          <- { face }: cash a token in
//   PUT  /doubles/faces                <- { faces: { "1": "...", ... } }: the house's own faces 1-13
//                                         (all but 11); left out or empty goes back to its blank
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { createMessage, getDb, getThread, listThreads, updateThreadActivity } from '../services/db.js';
import { saveFile } from '../services/files.js';
import { registry } from '../services/ws.js';
import type { AgentService } from '../services/agent.js';
import {
  DoublesError, EDITABLE_FACES, FACE_MAX, D20, faceTable, saveFaces, ROUNDS, abandonSession, activeSession, beginRound, getSession, listBag, markFound, partnerLabel,
  rollPrompt, rollRound, roundPrompt, startSession, tokenPrompt, useToken, type DoublesSession,
} from '../services/doubles.js';

const router = Router();
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

function fail(res: Response, error: unknown): void {
  if (error instanceof DoublesError) { res.status(error.status).json({ error: error.message }); return; }
  console.error('[Doubles]', error);
  res.status(500).json({ error: 'The dice rolled off the table. Try again.' });
}

const partnerName = (s: DoublesSession): string => partnerLabel(s.partner, s.friend);

/** Her line in the chat, then our turn on it, in the background. */
function postAndAsk(req: Request, threadId: string, visible: string, prompt: string, extra: { images?: Array<{ base64: string; mimeType: string }>; imageMessage?: { url: string; fileId: string; filename: string; size: number } } = {}): void {
  const thread = getThread(threadId);
  if (!thread) return;
  const now = new Date().toISOString();
  if (extra.imageMessage) {
    const picture = createMessage({
      id: crypto.randomUUID(), threadId, role: 'user', content: extra.imageMessage.url, contentType: 'image', platform: 'api',
      metadata: { fileId: extra.imageMessage.fileId, filename: extra.imageMessage.filename, size: extra.imageMessage.size, room: 'doubles' },
      createdAt: now,
    });
    registry.broadcast({ type: 'message', message: picture });
  }
  const line = createMessage({ id: crypto.randomUUID(), threadId, role: 'user', content: visible, platform: 'api', metadata: { room: 'doubles' }, createdAt: now });
  updateThreadActivity(threadId, now, true);
  registry.broadcast({ type: 'message', message: line });
  const agentService = req.app.locals.agentService as AgentService | undefined;
  if (!agentService) return;
  setImmediate(() => {
    void agentService
      .processMessage(threadId, `${visible}\n\n${prompt}`, { name: thread.name, type: thread.type }, { platform: 'api', ...(extra.images ? { images: extra.images } : {}) })
      .catch((err) => console.error('[Doubles] companion turn failed:', err));
  });
}

function lastEnded(): DoublesSession | null {
  const row = getDb().prepare("SELECT id FROM doubles_sessions WHERE status != 'active' ORDER BY COALESCE(ended_at, created_at) DESC LIMIT 1").get() as { id: string } | undefined;
  return row ? getSession(row.id) : null;
}

router.get('/doubles', (_req, res) => {
  try { res.json({ session: activeSession(), last: lastEnded(), bag: listBag(), table: faceTable(), blanks: D20, editable: EDITABLE_FACES, faceMax: FACE_MAX, rounds: ROUNDS }); }
  catch (error) { fail(res, error); }
});

router.put('/doubles/faces', (req, res) => {
  try { res.json({ table: saveFaces(req.body?.faces ?? {}) }); }
  catch (error) { fail(res, error); }
});

router.post('/doubles/start', (req, res) => {
  try {
    const thread = listThreads({ includeArchived: false, limit: 1 })[0];
    if (!thread) throw new DoublesError('Open a chat first, so the game has somewhere to talk.', 409);
    const session = startSession({ partner: req.body?.partner, friend: req.body?.friend, threadId: thread.id });
    res.status(201).json({ session });
  } catch (error) { fail(res, error); }
});

router.post('/doubles/round', (req, res) => {
  try {
    const current = activeSession();
    if (!current) throw new DoublesError('Start a game first.', 404);
    const { session, round } = beginRound(current.id, req.body ?? {});
    const friendLine = round.friendTask ? `\n${session.friend || 'My friend'}: ${round.friendTask}` : '';
    const visible = `🎲 Doubles & Dice · round ${round.round} of ${ROUNDS} with ${partnerName(session)}\nMe: ${round.yourTask} · ${round.minutes} min${friendLine}`;
    postAndAsk(req, session.threadId, visible, roundPrompt({ partner: session.partner, friend: session.friend, round: round.round, yourTask: round.yourTask, friendTask: round.friendTask, minutes: round.minutes }));
    res.json({ session });
  } catch (error) { fail(res, error); }
});

router.post('/doubles/roll', (req, res) => {
  try {
    const current = activeSession();
    if (!current) throw new DoublesError('Start a game first.', 404);
    const { session, round, outcome, loot, hunt } = rollRound(current.id);
    const table = faceTable();
    const chain = outcome.faces.length > 1 ? ` (${outcome.faces.map((f) => `${f} ${table[f]}`).join(' → ')})` : '';
    const landed = outcome.rewards.map((r) => `${r.face} · ${r.name}`).join(' + ');
    const visible = `🎲 Round ${round.round}: rolled ${landed}${chain}`;
    postAndAsk(req, session.threadId, visible, rollPrompt({ partner: session.partner, friend: session.friend, round: round.round, outcome, hunt, loot }));
    res.json({ session, outcome, loot, hunt });
  } catch (error) { fail(res, error); }
});

router.post('/doubles/abandon', (_req, res) => {
  try {
    const current = activeSession();
    if (current) abandonSession(current.id);
    res.json({ ok: true });
  } catch (error) { fail(res, error); }
});

router.post('/doubles/hunt/:roundId/:index', photoUpload.single('photo'), (req, res) => {
  try {
    const file = req.file;
    if (!file || !file.mimetype.startsWith('image/')) throw new DoublesError('Send a photo of what you found.');
    const row = getDb().prepare('SELECT s.thread_id AS threadId FROM doubles_rounds r JOIN doubles_sessions s ON s.id = r.session_id WHERE r.id = ?').get(req.params.roundId) as { threadId: string } | undefined;
    if (!row) throw new DoublesError('That round is gone.', 404);
    const found = markFound(String(req.params.roundId), Number(req.params.index));
    const saved = saveFile(file.buffer, file.originalname || 'found.jpg', file.mimetype);
    const visible = `🔎 Found: ${found.item} (${found.found}/${found.total})`;
    const prompt = `[Doubles & Dice: scavenger hunt] She found "${found.item}" (${found.found} of ${found.total}); her photo is attached. React to it, and judge whether it counts.${found.found === found.total ? ' That was the last one: she finished the hunt.' : ''}`;
    postAndAsk(req, row.threadId, visible, prompt, {
      images: [{ base64: file.buffer.toString('base64'), mimeType: file.mimetype }],
      imageMessage: { url: saved.url, fileId: saved.fileId, filename: saved.filename, size: saved.size },
    });
    res.json({ session: activeSession() ?? lastEnded(), found });
  } catch (error) { fail(res, error); }
});

router.post('/doubles/bag/:id/use', (req, res) => {
  try {
    const reward = useToken(String(req.params.id), req.body?.face);
    const thread = activeSession()?.threadId ?? listThreads({ includeArchived: false, limit: 1 })[0]?.id;
    if (thread) postAndAsk(req, thread, `🎟️ Cashing in a token: ${reward.face} · ${reward.name}`, tokenPrompt(reward));
    res.json({ bag: listBag(), reward });
  } catch (error) { fail(res, error); }
});

export default router;
