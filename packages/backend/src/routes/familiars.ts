// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House, the owner's side (behind the session wall):
//   GET  /api/familiars                 everyone, and the house diary
//   GET  /api/familiars/:id             one familiar and its own diary
//   POST /api/familiars/:id/act         {action} feed | cuddle | play | talk | boop
//   PUT  /api/familiars/:id/room        {habitat?, roomColors?}
//   PUT  /api/familiars/:id/name        {name}  for one who arrived unnamed, or a rename
//   GET  /api/familiars/:id/portrait    the portrait itself
//   PUT  /api/familiars/:id/portrait    a new portrait: multipart 'file', {galleryFile} from the Studio, or {fileId} for a house picture
//   GET  /api/familiars/:id/loop        the moving loop (served in pieces, for video)
//   PUT  /api/familiars/:id/loop        a new loop: multipart 'file' (mp4, webm, gif, webp), {galleryFile} or {fileId}
//   DELETE /api/familiars/:id/loop      take the loop down; the portrait shows again
//   POST /api/familiars/:id/give        {thing} give them something
//   POST /api/familiars/gifts/:giftId   {keep: boolean} answer a gift left out for you
//   GET  /api/familiars/cabinet         everything you kept
//   POST /api/familiars/:id/invite      {other} invite another familiar over
//   GET  /api/familiars/:id/games       the keepers, and this room's tug and Crooked Dice
//   POST /api/familiars/:id/games       {move} a move in one of them (see services/db/familiar-games.ts)

import { Router, type Request, type Response } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import multer from 'multer';
import {
  setFamiliarPortrait, setFamiliarLoop, clearFamiliarLoop, getFamiliarLoop, LOOP_MAX_BYTES,
  updateFamiliarCard, actOnFamiliar, getFamiliar, getFamiliarPortrait, isFamiliarAction, listFamiliarEvents, listFamiliars,
  setFamiliarRoom, type Familiar, type FamiliarEvent,
} from '../services/db/familiars.js';
import { listCompanions } from '../services/db/rooms.js';
import { getDb } from '../services/db/init.js';
import { getBytelightConfig } from '../config.js';
import { getFile } from '../services/files.js';
import { GALLERY_DIR } from '../services/image-gen.js';
import { OWNER_ID, companionKeepers, gamesOf, playMove, roomGame, type Move } from '../services/db/familiar-games.js';
import { isGame, GAME_NAMES } from '../services/familiar-own-games.js';
import { bondLabel } from '../services/familiar-social.js';
import { listBonds, visit } from '../services/db/familiar-social.js';
import { answerGift, giveToFamiliar, listCabinet, listGiftsWaiting, listHoard, type Trinket } from '../services/db/familiar-shiny.js';

const router = Router();

/** What the phone sees of a familiar. The raw body stays in the house. */
export function familiarView(f: Familiar) {
  return {
    id: f.id,
    name: f.name,
    shownName: f.shownName,
    aka: f.aka,
    species: f.species,
    role: f.role,
    temperamentWords: f.temperamentWords,
    gifts: f.gifts,
    favoriteOffering: f.favoriteOffering,
    habitat: f.habitat,
    threatLevel: f.threatLevel,
    householdNote: f.householdNote,
    hatchedFrom: f.hatchedFrom,
    mood: f.mood,
    moodWord: f.moodWord,
    roomColors: f.roomColors,
    portraitUrl: f.portraitAt ? `/api/familiars/${encodeURIComponent(f.id)}/portrait?v=${encodeURIComponent(f.portraitAt)}` : null,
    loopUrl: f.loopAt ? `/api/familiars/${encodeURIComponent(f.id)}/loop?v=${encodeURIComponent(f.loopAt)}` : null,
    loopKind: f.loopType ? (f.loopType.startsWith('video/') ? 'video' : 'image') : null,
    game: f.flair.game ?? null,
    gameName: f.flair.game ? GAME_NAMES[f.flair.game] : null,
    arrivedAt: f.arrivedAt,
  };
}

function trinketView(t: Trinket) {
  return { id: t.id, content: t.content, kind: t.kind, fromActor: t.fromActor, treasured: t.treasured, foundAt: t.foundAt, keptAt: t.keptAt };
}

/** A gift waiting for her, with who left it and how they would say it. */
function giftsView(familiars: Familiar[]) {
  const byId = new Map(familiars.map((f) => [f.id, f]));
  return listGiftsWaiting().map((t) => {
    const f = byId.get(t.familiarId);
    return { ...trinketView(t), familiarId: t.familiarId, familiarName: f ? callName(f) : 'Someone', portraitUrl: f ? familiarView(f).portraitUrl : null };
  });
}

/** What the diary calls a familiar: her name, or until she has one, what she is. */
const callName = (f: Familiar) => f.name || (f.species ? `The ${f.species}` : 'A familiar');

/** Who did it, as the diary says it: you, a companion's name, the house, or another familiar. */
function actorNames(): (actor: string) => string {
  const companions = new Map(listCompanions().map((c) => [c.id, c.display_name || c.id]));
  for (const k of companionKeepers()) companions.set(k.id, k.name);
  const familiars = new Map(listFamiliars().map((f) => [f.id, callName(f)]));
  return (actor) => {
    if (actor === 'owner') return 'You';
    if (actor === 'house') return 'The house';
    return companions.get(actor) ?? familiars.get(actor) ?? actor;
  };
}

function diaryView(events: FamiliarEvent[], nameOf: (a: string) => string, familiarName?: (id: string) => string | null) {
  return events.map((e) => ({
    id: e.id,
    familiarId: e.familiarId,
    familiarName: familiarName ? familiarName(e.familiarId) : undefined,
    actor: e.actor,
    actorName: nameOf(e.actor),
    kind: e.kind,
    outcome: typeof e.detail.outcome === 'string' ? e.detail.outcome : null,
    line: typeof e.detail.line === 'string' ? e.detail.line : null,
    at: e.createdAt,
  }));
}

/** The whole house's diary, newest first. */
function houseDiary(limit: number): FamiliarEvent[] {
  const rows = getDb()
    .prepare('SELECT * FROM familiar_events ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{ id: number; familiar_id: string; actor: string; kind: string; detail: string; created_at: string }>;
  return rows.map((r) => {
    let detail: Record<string, unknown> = {};
    try { detail = JSON.parse(r.detail) as Record<string, unknown>; } catch { /* stays empty */ }
    return { id: r.id, familiarId: r.familiar_id, actor: r.actor, kind: r.kind, detail, createdAt: r.created_at };
  });
}

const missing = (res: Response) => res.status(404).json({ error: 'No familiar by that name lives here.' });

router.get('/', (_req, res) => {
  const familiars = listFamiliars();
  const names = new Map(familiars.map((f) => [f.id, callName(f)]));
  res.json({
    familiars: familiars.map(familiarView),
    diary: diaryView(houseDiary(40), actorNames(), (id) => names.get(id) ?? null),
    gifts: giftsView(familiars),
  });
});

// These two sit before /:id, so 'cabinet' and 'gifts' are never read as a familiar's id.
router.get('/cabinet', (_req, res) => {
  const familiars = new Map(listFamiliars().map((f) => [f.id, callName(f)]));
  res.json({ cabinet: listCabinet().map((t) => ({ ...trinketView(t), fromName: familiars.get(t.familiarId) ?? 'Someone' })) });
});

router.post('/gifts/:giftId', (req, res) => {
  const keep = (req.body ?? {}).keep;
  if (typeof keep !== 'boolean') { res.status(400).json({ error: 'keep must be true or false' }); return; }
  const done = answerGift(req.params.giftId, keep);
  if (!done) { res.status(404).json({ error: 'That gift is not waiting any more.' }); return; }
  res.json({ gift: trinketView(done.trinket), line: done.line, gifts: giftsView(listFamiliars()) });
});

router.get('/:id', (req, res) => {
  const f = getFamiliar(req.params.id);
  if (!f) return missing(res);
  res.json({ familiar: familiarView(f), diary: diaryView(listFamiliarEvents(f.id, 40), actorNames()), hoard: listHoard(f.id).map(trinketView), bonds: bondsView(f.id) });
});

router.post('/:id/act', (req, res) => {
  const action = (req.body ?? {}).action;
  if (!isFamiliarAction(action)) {
    res.status(400).json({ error: 'action must be one of feed, cuddle, play, talk, boop' });
    return;
  }
  const done = actOnFamiliar(req.params.id, 'owner', action, { timezone: getBytelightConfig().identity.timezone });
  if (!done) return missing(res);
  const familiar = familiarView(done.familiar);
  res.json({ familiar, outcome: done.outcome, line: done.line });
});

router.post('/:id/give', (req, res) => {
  const thing = (req.body ?? {}).thing;
  if (typeof thing !== 'string' || !thing.trim()) { res.status(400).json({ error: 'Give them something, even something small.' }); return; }
  const done = giveToFamiliar(req.params.id, 'owner', thing);
  if (!done) return missing(res);
  res.json({ familiar: familiarView(done.familiar), outcome: done.outcome, line: done.line, hoard: listHoard(done.familiar.id).map(trinketView) });
});

/** Everyone else in the house, as this familiar sees them: closest first, rivals last. */
function bondsView(id: string) {
  const others = new Map(listFamiliars().map((o) => [o.id, o]));
  return listBonds(id)
    .map((b) => {
      const o = others.get(b.otherId)!;
      return { otherId: b.otherId, name: callName(o), portraitUrl: familiarView(o).portraitUrl, affinity: Math.round(b.affinity * 100) / 100, label: bondLabel(b.affinity), note: b.note };
    })
    .sort((x, y) => y.affinity - x.affinity);
}

router.post('/:id/invite', (req, res) => {
  const other = (req.body ?? {}).other;
  if (typeof other !== 'string' || other === req.params.id) { res.status(400).json({ error: 'Invite someone else over.' }); return; }
  // The guest visits the room she is in.
  const done = visit(other, req.params.id, { invitedBy: 'You' });
  if (!done) return missing(res);
  res.json({ line: done.line, bonds: bondsView(String(req.params.id)) });
});

const keepersView = () => [{ id: OWNER_ID, name: 'You', you: true }, ...companionKeepers().map((k) => ({ ...k, you: false }))];

router.get('/:id/games', (req, res) => {
  const f = getFamiliar(req.params.id);
  if (!f) return missing(res);
  res.json({ keepers: keepersView(), ...gamesOf(f.id), ...roomGame(f) });
});

router.post('/:id/games', (req, res) => {
  const move = (req.body ?? {}).move as Move | undefined;
  if (!move || !isGame(move.game) || typeof move.kind !== 'string') { res.status(400).json({ error: 'That is not a move.' }); return; }
  try {
    const done = playMove(req.params.id, OWNER_ID, move);
    if (!done) return missing(res);
    const f = getFamiliar(req.params.id)!;
    res.json({ keepers: keepersView(), ...gamesOf(f.id), ...roomGame(f), line: done.line });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'That move did not work.' });
  }
});

router.put('/:id/room', (req, res) => {
  const body = (req.body ?? {}) as { habitat?: unknown; roomColors?: unknown };
  const f = setFamiliarRoom(req.params.id, { habitat: body.habitat, roomColors: body.roomColors });
  if (!f) return missing(res);
  res.json({ familiar: familiarView(f) });
});

router.put('/:id/name', (req, res) => {
  const name = (req.body ?? {}).name;
  if (typeof name !== 'string' || !name.trim()) { res.status(400).json({ error: 'a name, please' }); return; }
  const f = updateFamiliarCard(req.params.id, { name });
  if (!f) return missing(res);
  res.json({ familiar: familiarView(f) });
});

router.get('/:id/portrait', (req, res) => {
  const p = getFamiliarPortrait(req.params.id);
  if (!p) return missing(res);
  res.set({
    'Content-Type': p.type,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  res.end(p.bytes);
});

// Pictures come in three ways: a file from the phone, something painted (or
// filmed) in the Studio, by its gallery name, or a house picture by its id.
// Either way the bytes are copied in, so tidying the Studio or the file shelf
// never takes a familiar's face with it.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LOOP_MAX_BYTES } });

/** The bytes a request brought: an upload, a Studio piece by name, or a house picture by id. */
export function incomingBytes(req: Request): Buffer | string {
  if (req.file?.buffer?.length) return req.file.buffer;
  const galleryFile = (req.body ?? {}).galleryFile;
  if (typeof galleryFile === 'string' && galleryFile) {
    const path = join(GALLERY_DIR, basename(galleryFile));
    if (!existsSync(path)) return 'That piece is not in the Studio any more.';
    return readFileSync(path);
  }
  const fileId = (req.body ?? {}).fileId;
  if (typeof fileId === 'string' && fileId) {
    const file = getFile(fileId);
    if (!file) return 'That picture is not in the house any more.';
    return readFileSync(file.path);
  }
  return 'Send a picture, or pick one from the house.';
}

/** Hands an upload to the store and answers with the familiar, or a plain reason. */
function hang(res: Response, run: () => Familiar | null) {
  try {
    const f = run();
    if (!f) return missing(res);
    res.json({ familiar: familiarView(f) });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'That did not work.' });
  }
}

export const single = (req: Request, res: Response, next: (err?: unknown) => void) =>
  upload.single('file')(req, res, (err: unknown) => {
    if (err) { res.status(400).json({ error: err instanceof Error && /too large/i.test(err.message) ? 'That one is over 40 MB.' : 'The upload did not come through.' }); return; }
    next();
  });

router.put('/:id/portrait', single, (req, res) => {
  const bytes = incomingBytes(req);
  if (typeof bytes === 'string') { res.status(400).json({ error: bytes }); return; }
  hang(res, () => setFamiliarPortrait(req.params.id, bytes));
});

router.get('/:id/loop', (req, res) => {
  const loop = getFamiliarLoop(req.params.id);
  if (!loop) return missing(res);
  res.set({
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  res.type(loop.type);
  // sendFile answers Range requests, which is how a phone plays a video
  res.sendFile(loop.path, { acceptRanges: true });
});

router.put('/:id/loop', single, (req, res) => {
  const bytes = incomingBytes(req);
  if (typeof bytes === 'string') { res.status(400).json({ error: bytes }); return; }
  hang(res, () => setFamiliarLoop(req.params.id, bytes));
});

router.delete('/:id/loop', (req, res) => {
  hang(res, () => clearFamiliarLoop(req.params.id));
});

export default router;
