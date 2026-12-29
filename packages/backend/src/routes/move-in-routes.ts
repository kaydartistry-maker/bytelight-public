// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { Router } from 'express';
import { getMessage } from '../services/db/messages.js';
import { clearAllThreadSessions } from '../services/db/threads.js';
import { restAllHeartbeats } from '../services/heartbeat/supervisor.js';
import { finishMoveIn, movingIn, MOVE_IN_STEPS, readMoveIn, writeMoveIn, type MoveInState, type MoveInStep } from '../services/move-in.js';
import { hasOwnWords, saveInstructions, sectionsFor, withoutMarks } from '../services/move-in-file.js';
import { helloRunning, startHello, type HelloAgent } from '../services/move-in-hello.js';
import { residents } from '../services/residents.js';
import { forgetCodexRooms } from '../services/runtimes/index.js';

// ============================================================================
// Moving in (services/move-in.ts): the phone's first-open screens. Behind the
// auth boundary. A house that has moved in answers { open: false } and refuses
// every write, so nothing here can touch a lived-in house's CLAUDE.md.
// ============================================================================

function view() {
  if (!movingIn()) return { open: false as const };
  const s = readMoveIn();
  // 'running' with nothing running is a restart mid-hello: the app asks again.
  const hello = s.hello.status === 'running' && !helloRunning() ? { ...s.hello, status: 'idle' as const } : s.hello;
  return {
    open: true as const,
    step: s.step,
    mode: s.mode,
    drafts: s.drafts,
    whole: s.whole,
    companions: residents().map((r) => ({ id: r.id, name: r.name })),
    ownWords: hasOwnWords(),
    hello: {
      status: hello.status,
      trouble: hello.trouble ?? null,
      detail: hello.detail ?? null,
      threadId: hello.threadId ?? null,
      messages: (hello.messageIds ?? []).map((id) => getMessage(id)).filter((m) => m && !m.deleted_at),
    },
  };
}

/** Only the boxes this house has, only text. */
function draftsFrom(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { id } of residents()) {
    const text = (raw as Record<string, unknown>)[id];
    if (typeof text === 'string') out[id] = text;
  }
  return out;
}

function boxesFrom(body: Record<string, unknown>): Pick<MoveInState, 'mode' | 'drafts' | 'whole'> {
  const was = readMoveIn();
  return {
    mode: body.mode === 'whole' ? 'whole' : body.mode === 'each' ? 'each' : was.mode,
    drafts: 'drafts' in body ? draftsFrom(body.drafts) : was.drafts,
    whole: typeof body.whole === 'string' ? body.whole : was.whole,
  };
}

export function createMoveInRoutes(): Router {
  const router = Router();

  router.get('/move-in', (_req, res) => { res.json(view()); });

  router.use('/move-in', (_req, res, next) => {
    if (movingIn()) { next(); return; }
    res.status(409).json({ error: 'This house has already moved in.', open: false });
  });

  // Which screen she is on, and what is in the boxes so far.
  router.put('/move-in', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<MoveInState> = boxesFrom(body);
    if (body.step !== undefined) {
      if (!MOVE_IN_STEPS.includes(body.step as MoveInStep)) { res.status(400).json({ error: 'No such step' }); return; }
      patch.step = body.step as MoveInStep;
    }
    writeMoveIn(patch);
    res.json(view());
  });

  // Word for word into CLAUDE.md. { keep: true } leaves the file exactly as it is.
  router.post('/move-in/instructions', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (helloRunning()) { res.status(409).json({ error: 'hello_running' }); return; }
    if (body.keep === true) { writeMoveIn({ step: 'faces' }); res.json(view()); return; }
    const boxes = boxesFrom(body);
    const text = boxes.mode === 'whole'
      ? withoutMarks(boxes.whole)
      : sectionsFor(residents().map((r) => ({ name: r.name, text: boxes.drafts[r.id] ?? '' })));
    if (!text.trim()) { res.status(400).json({ error: 'nothing_to_save' }); return; }
    try {
      const { changed, backup } = saveInstructions(text);
      if (changed) {
        console.log(`[move-in] CLAUDE.md saved (${text.length} characters)${backup ? `; the one before is at ${backup}` : ''}`);
        // Anyone already awake wakes again with the new words, and says hello as themselves.
        // The other engines' saved sessions go as well, or they'd carry on the old talk.
        restAllHeartbeats();
        clearAllThreadSessions();
        forgetCodexRooms();
      }
      writeMoveIn({ ...boxes, step: 'faces', ...(changed ? { hello: { status: 'idle' as const } } : {}) });
      res.json(view());
    } catch (err) {
      console.error('[move-in] could not save CLAUDE.md:', err);
      res.status(500).json({ error: 'save_failed' });
    }
  });

  // They speak first. Answers at once; GET /move-in says how it went.
  router.post('/move-in/hello', (req, res) => {
    const agent = req.app.locals.agentService as HelloAgent | undefined;
    if (!agent) { res.status(503).json({ error: 'The engine is not up yet' }); return; }
    void startHello(agent);
    res.json(view());
  });

  router.post('/move-in/finish', (_req, res) => {
    finishMoveIn('wizard');
    res.json(view());
  });

  return router;
}
