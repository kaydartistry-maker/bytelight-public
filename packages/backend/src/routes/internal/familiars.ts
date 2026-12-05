// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's side door (localhost only), for moving familiars in
// and keeping their cards:
//   GET   /api/internal/familiars                 everyone, with their bodies
//   POST  /api/internal/familiars                 {as?, card fields, temperament?, roomColors?, flair?}
//   PATCH /api/internal/familiars/:id             card fields, flair, temperament
//   PUT   /api/internal/familiars/:id/portrait    {base64}
//   PUT   /api/internal/familiars/:id/loop        {base64}  mp4, webm, gif or webp (about 37 MB at most this way)
//   POST  /api/internal/familiars/:id/give        {as, thing}  a companion gives them something
//   POST  /api/internal/familiars/:id/act         {as, action}  feed | cuddle | play | talk | boop, as a companion
//   GET   /api/internal/familiars/:id/games       this room's tug and Crooked Dice
//   POST  /api/internal/familiars/:id/games       {as, move}  a companion's move
//   PUT   /api/internal/familiars/keepers         {keepers: [{id, name, emoji?}]}  the companions who play
//   PUT   /api/internal/familiars/bond            {a, b, affinity, note?}  how two familiars feel about each other
//   POST  /api/internal/familiars/:id/visit       {to}  send one to see another (a playdate)
//   POST  /api/internal/familiars/:id/treasure    {thing, contested?}  put a treasure in its hoard
//   GET   /api/internal/familiar-eggs             the eggs still in the nest
//   POST  /api/internal/familiar-eggs             {as?, look?, giver?, base64?}  bring an egg
//   POST  /api/internal/familiar-eggs/:id/warm    {as}  a companion holds it a while
// Nothing here removes a familiar or an egg, and nothing here hatches one: that is the owner's moment.

import { Router } from 'express';
import { requireLocalhost } from '../../middleware/localhost.js';
import {
  createFamiliar, listFamiliars, setFamiliarPortrait, setFamiliarLoop, updateFamiliarCard, sniffImageType, PORTRAIT_MAX_BYTES, type FamiliarCard,
} from '../../services/db/familiars.js';
import { familiarView } from '../familiars.js';
import { eggView } from '../familiar-eggs.js';
import { layEgg, listEggs, setEggPicture, warmEgg } from '../../services/db/familiar-eggs.js';
import { giveToFamiliar, listHoard } from '../../services/db/familiar-shiny.js';
import { companionKeepers, gamesOf, playMove, roomGame, setCompanionKeepers, type Move } from '../../services/db/familiar-games.js';
import { actOnFamiliar, getFamiliar, isFamiliarAction } from '../../services/db/familiars.js';
import { placeTreasure, setBond, visit } from '../../services/db/familiar-social.js';
import { getBytelightConfig } from '../../config.js';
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

const who = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : fallback);

router.get('/internal/familiar-eggs', requireLocalhost, (_req, res) => {
  res.json({ eggs: listEggs().map(eggView) });
});

router.post('/internal/familiar-eggs', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const bytes = typeof body.base64 === 'string' && body.base64 ? Buffer.from(body.base64, 'base64') : null;
  if (bytes && (!sniffImageType(bytes) || bytes.length > PORTRAIT_MAX_BYTES)) {
    res.status(400).json({ error: 'An egg picture must be a png, jpeg or webp under 6 MB.' });
    return;
  }
  const egg = layEgg(who(body.as, 'house'), { look: body.look, giver: body.giver });
  res.json({ success: true, egg: eggView((bytes && setEggPicture(egg.id, bytes)) || egg) });
});

router.post('/internal/familiar-eggs/:id/warm', requireLocalhost, (req, res) => {
  const as = who((req.body ?? {}).as, '');
  if (!as) { res.status(400).json({ error: 'as is required: who is holding it?' }); return; }
  const done = warmEgg(req.params.id, as, 'companion');
  if (!done) { res.status(404).json({ error: 'no egg with that id' }); return; }
  res.json({ success: true, egg: eggView(done.egg), counted: done.counted, line: done.line });
});

router.post('/internal/familiars/:id/give', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const as = who(body.as, '');
  if (!as) { res.status(400).json({ error: 'as is required: who is giving it?' }); return; }
  if (typeof body.thing !== 'string' || !body.thing.trim()) { res.status(400).json({ error: 'thing is required' }); return; }
  const done = giveToFamiliar(req.params.id, as, body.thing);
  if (!done) { res.status(404).json({ error: 'no familiar with that id' }); return; }
  res.json({ success: true, outcome: done.outcome, line: done.line, hoard: listHoard(done.familiar.id).map((t) => t.content) });
});

router.put('/internal/familiars/keepers', requireLocalhost, (req, res) => {
  res.json({ success: true, keepers: setCompanionKeepers((req.body ?? {}).keepers) });
});

router.post('/internal/familiars/:id/act', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const as = who(body.as, '');
  if (!as) { res.status(400).json({ error: 'as is required: who is it?' }); return; }
  if (!isFamiliarAction(body.action)) { res.status(400).json({ error: 'action must be one of feed, cuddle, play, talk, boop' }); return; }
  const done = actOnFamiliar(req.params.id, as, body.action, { timezone: getBytelightConfig().identity.timezone });
  if (!done) { res.status(404).json({ error: 'no familiar with that id' }); return; }
  res.json({ success: true, outcome: done.outcome, line: done.line, mood: done.familiar.moodWord });
});

router.get('/internal/familiars/:id/games', requireLocalhost, (req, res) => {
  const f = getFamiliar(String(req.params.id));
  res.json({ keepers: companionKeepers(), ...gamesOf(String(req.params.id)), ...(f ? roomGame(f) : {}) });
});

router.post('/internal/familiars/:id/games', requireLocalhost, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const as = who(body.as, '');
  const move = body.move as Move | undefined;
  if (!as || !move || typeof move !== 'object') { res.status(400).json({ error: 'as and move are required' }); return; }
  try {
    const done = playMove(req.params.id, as, move);
    if (!done) { res.status(404).json({ error: 'no familiar with that id' }); return; }
    const f = getFamiliar(String(req.params.id));
    res.json({ success: true, line: done.line, ...(f ? roomGame(f) : {}) });
  } catch (error) {
    res.status(400).json({ error: errMessage(error) });
  }
});

router.put('/internal/familiars/bond', requireLocalhost, (req, res) => {
  const { a, b, affinity, note } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof a !== 'string' || typeof b !== 'string' || !getFamiliar(a) || !getFamiliar(b) || a === b) { res.status(400).json({ error: 'two different familiar ids, please' }); return; }
  if (typeof affinity !== 'number' || !Number.isFinite(affinity)) { res.status(400).json({ error: 'affinity is a number from -1 (sworn rivals) to 1 (best friends)' }); return; }
  res.json({ success: true, bond: setBond(a, b, affinity, typeof note === 'string' ? note : undefined) });
});

router.post('/internal/familiars/:id/visit', requireLocalhost, (req, res) => {
  const to = (req.body ?? {}).to;
  const done = visit(String(req.params.id), to);
  if (!done) { res.status(404).json({ error: 'two different familiar ids, please' }); return; }
  res.json({ success: true, ...done });
});

router.post('/internal/familiars/:id/treasure', requireLocalhost, (req, res) => {
  const { thing, contested } = (req.body ?? {}) as Record<string, unknown>;
  const id = typeof thing === 'string' ? placeTreasure(String(req.params.id), thing, { contested: contested === true }) : null;
  if (!id) { res.status(400).json({ error: 'a familiar id and a thing, please' }); return; }
  res.json({ success: true, trinketId: id });
});

export default router;
