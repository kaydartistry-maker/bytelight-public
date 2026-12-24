// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// An artifact's saved space, for the phone's bridge (authed; api.ts mounts it after auth).
//   GET    /artifacts/:id/data          { keys }
//   GET    /artifacts/:id/data/:key     { value }   (null when nothing saved)
//   PUT    /artifacts/:id/data/:key     { value }   → { ok }
//   DELETE /artifacts/:id/data/:key                 → { ok }
import { Router } from 'express';
import {
  ArtifactDataRefused,
  listArtifactKeys,
  loadArtifactValue,
  removeArtifactValue,
  saveArtifactValue,
} from '../services/db/artifact-data.js';

const router = Router();

function fail(res: import('express').Response, err: unknown): void {
  if (err instanceof ArtifactDataRefused) { res.status(400).json({ error: err.message }); return; }
  console.error('[artifact-data]', err);
  res.status(500).json({ error: 'The house could not reach that saved space.' });
}

router.get('/artifacts/:id/data', (req, res) => {
  try { res.json({ keys: listArtifactKeys(req.params.id) }); } catch (err) { fail(res, err); }
});

router.get('/artifacts/:id/data/:key', (req, res) => {
  try { res.json({ value: loadArtifactValue(req.params.id, req.params.key) }); } catch (err) { fail(res, err); }
});

router.put('/artifacts/:id/data/:key', (req, res) => {
  try { saveArtifactValue(req.params.id, req.params.key, req.body?.value); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

router.delete('/artifacts/:id/data/:key', (req, res) => {
  try { removeArtifactValue(req.params.id, req.params.key); res.json({ ok: true }); } catch (err) { fail(res, err); }
});

export default router;
