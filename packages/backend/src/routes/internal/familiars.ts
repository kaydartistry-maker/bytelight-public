// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's side door (localhost only), for moving familiars in
// and keeping their cards:
//   GET   /api/internal/familiars                 everyone, with their bodies
//   POST  /api/internal/familiars                 {as?, card fields, temperament?, roomColors?, flair?}
//   PATCH /api/internal/familiars/:id             card fields, flair, temperament
//   PUT   /api/internal/familiars/:id/portrait    {base64}
//   PUT   /api/internal/familiars/:id/loop        {base64}  mp4, webm, gif or webp (about 37 MB at most this way)
// Nothing here removes a familiar.

import { Router } from 'express';
import { requireLocalhost } from '../../middleware/localhost.js';
import {
  createFamiliar, listFamiliars, setFamiliarPortrait, setFamiliarLoop, updateFamiliarCard, type FamiliarCard,
} from '../../services/db/familiars.js';
import { familiarView } from '../familiars.js';
import { errMessage } from '../../util/errors.js';

const router = Router();

const CARD_KEYS = [
  'name', 'aka', 'species', 'role', 'temperamentWords', 'gifts', 'favoriteOffering', 'habitat',
  'threatLevel', 'householdNote', 'hatchedFrom',
] as const;

function cardFrom(body: Record<string, unknown>): FamiliarCard {
  const card: Record<string, unknown> = {};
  for (const k of CARD_KEYS) if (k in body) card[k] = body[k];
  return card as FamiliarCard;
}

router.get('/internal/familiars', requireLocalhost, (_req, res) => {
  res.json({
    familiars: listFamiliars().map((f) => ({ ...familiarView(f), chemistry: f.chemistry, temperament: f.temperament, flair: f.flair })),
  });
});

router.post('/internal/familiars', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const named = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  if (!named(body.name) && !named(body.species)) {
    // A familiar can arrive unnamed (hers to name), but not as nothing at all.
    res.status(400).json({ error: 'a familiar needs a name or a species' });
    return;
  }
  const actor = typeof body.as === 'string' && body.as.trim() ? body.as.trim().slice(0, 40) : 'house';
  const temperament = body.temperament && typeof body.temperament === 'object' ? body.temperament : {};
  const f = createFamiliar(actor, cardFrom(body), temperament, new Date(), {
    roomColors: Array.isArray(body.roomColors) ? (body.roomColors as string[]) : [],
    flair: body.flair && typeof body.flair === 'object' ? body.flair : {},
  });
  res.json({ success: true, familiar: familiarView(f) });
});

router.patch('/internal/familiars/:id', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const changes: Record<string, unknown> = { ...cardFrom(body) };
  if ('flair' in body) changes.flair = body.flair;
  if ('temperament' in body) changes.temperament = body.temperament;
  const f = updateFamiliarCard(req.params.id, changes);
  if (!f) { res.status(404).json({ error: 'no familiar with that id' }); return; }
  res.json({ success: true, familiar: familiarView(f) });
});

router.put('/internal/familiars/:id/portrait', requireLocalhost, (req, res) => {
  const b64 = (req.body ?? {}).base64;
  if (typeof b64 !== 'string' || !b64) { res.status(400).json({ error: 'base64 is required' }); return; }
  try {
    const f = setFamiliarPortrait(req.params.id, Buffer.from(b64, 'base64'));
    if (!f) { res.status(404).json({ error: 'no familiar with that id' }); return; }
    res.json({ success: true, familiar: familiarView(f) });
  } catch (error) {
    res.status(400).json({ error: errMessage(error) });
  }
});

router.put('/internal/familiars/:id/loop', requireLocalhost, (req, res) => {
  const b64 = (req.body ?? {}).base64;
  if (typeof b64 !== 'string' || !b64) { res.status(400).json({ error: 'base64 is required' }); return; }
  try {
    const f = setFamiliarLoop(req.params.id, Buffer.from(b64, 'base64'));
    if (!f) { res.status(404).json({ error: 'no familiar with that id' }); return; }
    res.json({ success: true, familiar: familiarView(f) });
  } catch (error) {
    res.status(400).json({ error: errMessage(error) });
  }
});

export default router;
