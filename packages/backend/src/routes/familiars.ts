// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House, the owner's side (behind the session wall):
//   GET  /api/familiars                 everyone, and the house diary
//   GET  /api/familiars/:id             one familiar and its own diary
//   POST /api/familiars/:id/act         {action} feed | cuddle | play | talk | boop
//   PUT  /api/familiars/:id/room        {habitat?, roomColors?}
//   PUT  /api/familiars/:id/name        {name}  for one who arrived unnamed, or a rename
//   GET  /api/familiars/:id/portrait    the portrait itself

import { Router, type Response } from 'express';
import {
  updateFamiliarCard, actOnFamiliar, getFamiliar, getFamiliarPortrait, isFamiliarAction, listFamiliarEvents, listFamiliars,
  setFamiliarRoom, type Familiar, type FamiliarEvent,
} from '../services/db/familiars.js';
import { listCompanions } from '../services/db/rooms.js';
import { getDb } from '../services/db/init.js';
import { getBytelightConfig } from '../config.js';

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
    arrivedAt: f.arrivedAt,
  };
}

/** What the diary calls a familiar: her name, or until she has one, what she is. */
const callName = (f: Familiar) => f.name || (f.species ? `The ${f.species}` : 'A familiar');

/** Who did it, as the diary says it: you, a companion's name, the house, or another familiar. */
function actorNames(): (actor: string) => string {
  const companions = new Map(listCompanions().map((c) => [c.id, c.display_name || c.id]));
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
  });
});

router.get('/:id', (req, res) => {
  const f = getFamiliar(req.params.id);
  if (!f) return missing(res);
  res.json({ familiar: familiarView(f), diary: diaryView(listFamiliarEvents(f.id, 40), actorNames()) });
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

export default router;
