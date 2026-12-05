// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's eggs, the owner's side (behind the session wall):
//   GET  /api/familiar-eggs                the eggs still in the nest
//   GET  /api/familiar-eggs/:id            one egg and who warmed it
//   POST /api/familiar-eggs                bring an egg: {look?, giver?} plus an optional picture
//                                          (multipart 'file', {galleryFile} or {fileId})
//   PUT  /api/familiar-eggs/:id/picture    a new picture for it, the same three ways
//   GET  /api/familiar-eggs/:id/picture    the picture itself
//   POST /api/familiar-eggs/:id/warm       hold it a while
//   POST /api/familiar-eggs/:id/hatch      open a ready egg; the dream carries on in the background

import { Router, type Response } from 'express';
import {
  getEgg, getEggPicture, layEgg, listEggEvents, listEggs, setEggPicture, warmEgg,
  type EggEvent, type FamiliarEgg,
} from '../services/db/familiar-eggs.js';
import { listFamiliars, PORTRAIT_MAX_BYTES, sniffImageType } from '../services/db/familiars.js';
import { listCompanions } from '../services/db/rooms.js';
import { startHatch } from '../services/familiar-hatch.js';
import { incomingBytes, single } from './familiars.js';

const router = Router();

/** What the phone sees of an egg. Warmth is a feeling, so it goes out rounded. */
export function eggView(e: FamiliarEgg) {
  return {
    id: e.id,
    look: e.look,
    giver: e.giver,
    warmth: Math.round(e.warmth * 100) / 100,
    state: e.state,
    hatchedFamiliarId: e.hatchedFamiliarId,
    hatchNote: e.hatchNote,
    pictureUrl: e.pictureAt ? `/api/familiar-eggs/${encodeURIComponent(e.id)}/picture?v=${encodeURIComponent(e.pictureAt)}` : null,
    createdAt: e.createdAt,
  };
}

function eggDiary(events: EggEvent[]) {
  const companions = new Map(listCompanions().map((c) => [c.id, c.display_name || c.id]));
  const familiars = new Map(listFamiliars().map((f) => [f.id, f.name || (f.species ? `The ${f.species}` : 'A familiar')]));
  const nameOf = (a: string) => (a === 'owner' ? 'You' : a === 'house' ? 'The house' : companions.get(a) ?? familiars.get(a) ?? a);
  return events.map((e) => ({
    id: e.id, actor: e.actor, actorName: nameOf(e.actor), kind: e.kind,
    line: typeof e.detail.line === 'string' ? e.detail.line : null,
    familiarId: typeof e.detail.familiarId === 'string' ? e.detail.familiarId : null,
    at: e.createdAt,
  }));
}

const missing = (res: Response) => res.status(404).json({ error: 'There is no egg like that in the nest.' });

/** Whether a request brought a picture at all (a picture is optional when an egg arrives). */
const bringsPicture = (body: Record<string, unknown>, file: unknown) =>
  !!file || (typeof body.galleryFile === 'string' && !!body.galleryFile) || (typeof body.fileId === 'string' && !!body.fileId);

router.get('/', (_req, res) => {
  res.json({ eggs: listEggs().map(eggView) });
});

router.get('/:id', (req, res) => {
  const e = getEgg(req.params.id);
  if (!e) return missing(res);
  res.json({ egg: eggView(e), diary: eggDiary(listEggEvents(e.id)) });
});

router.post('/', single, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  let bytes: Buffer | null = null;
  if (bringsPicture(body, req.file)) {
    const got = incomingBytes(req);
    if (typeof got === 'string') { res.status(400).json({ error: got }); return; }
    bytes = got;
  }
  // The picture is checked before the egg exists, so a bad one never leaves a bare egg behind.
  if (bytes && (!sniffImageType(bytes) || bytes.length > PORTRAIT_MAX_BYTES)) {
    res.status(400).json({ error: 'An egg picture must be a png, jpeg or webp under 6 MB.' });
    return;
  }
  const egg = layEgg('owner', { look: body.look, giver: body.giver });
  if (bytes) setEggPicture(egg.id, bytes);
  res.json({ egg: eggView(getEgg(egg.id)!) });
});

router.put('/:id/picture', single, (req, res) => {
  const bytes = incomingBytes(req);
  if (typeof bytes === 'string') { res.status(400).json({ error: bytes }); return; }
  try {
    const e = setEggPicture(req.params.id, bytes);
    if (!e) return missing(res);
    res.json({ egg: eggView(e) });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'That picture did not take.' });
  }
});

router.get('/:id/picture', (req, res) => {
  const p = getEggPicture(req.params.id);
  if (!p) return missing(res);
  res.set({
    'Content-Type': p.type,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  res.end(p.bytes);
});

router.post('/:id/warm', (req, res) => {
  const done = warmEgg(req.params.id, 'owner', 'owner');
  if (!done) return missing(res);
  res.json({ egg: eggView(done.egg), counted: done.counted, line: done.line });
});

router.post('/:id/hatch', (req, res) => {
  const e = getEgg(req.params.id);
  if (!e) return missing(res);
  const started = startHatch(e.id);
  if (!started) {
    res.status(409).json({ error: e.state === 'warming' ? 'Not yet. It still wants holding.' : 'It is already on its way.', egg: eggView(e) });
    return;
  }
  void started.done.catch((error) => console.warn('[familiars] hatch failed:', error instanceof Error ? error.message : error));
  res.status(202).json({ egg: eggView(started.egg) });
});

export default router;
