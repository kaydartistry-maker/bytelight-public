// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The owner's side of the toy for screens that don't hold it: what is going on,
// STOP, and the shelf of saved patterns. Behind the house's sign-in (api.ts). Control and limits are given on
// the phone itself, so there is no door for them here.
import { Router } from 'express';
import { toyPeople, toys } from '../services/toys.js';
import { dropPattern, listPatterns, renamePattern, savePattern } from '../services/toy-patterns.js';

const router = Router();

router.get('/', (_req, res) => { res.json({ view: toys.view(), companions: toyPeople() }); });

/** Answers as soon as control is gone here. What the phone said comes in the view. */
router.post('/stop', (_req, res) => { void toys.stop(); res.json({ view: toys.view() }); });
router.post('/clear', (_req, res) => { toys.clear(); res.json({ view: toys.view() }); });

router.get('/patterns', (_req, res) => { res.json({ patterns: listPatterns() }); });
router.post('/patterns', (req, res) => {
  const saved = savePattern(null, req.body ?? {});
  if (!saved.ok) { res.status(saved.status).json({ error: saved.why }); return; }
  res.status(saved.isNew ? 201 : 200).json({ pattern: saved.pattern });
});
router.patch('/patterns/:id', (req, res) => {
  const renamed = renamePattern(null, req.params.id, req.body?.name);
  if (!renamed.ok) { res.status(renamed.status).json({ error: renamed.why }); return; }
  res.json({ pattern: renamed.pattern });
});
router.delete('/patterns/:id', (req, res) => {
  const gone = dropPattern(null, req.params.id);
  if (!gone.ok) { res.status(gone.status).json({ error: gone.why }); return; }
  res.json({ ok: true });
});

export default router;
