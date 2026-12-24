// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// On Set, her door: POST /api/story-shelf/cold-open { hand } → { book }, a new take. api.ts mounts it after auth.
import { Router } from 'express';
import { StoryShelfError } from '../services/db/story-shelf.js';
import { curtainUp } from '../services/cold-open.js';
import { summaryOf } from '../services/story-shelf.js';

const router = Router();

router.post('/story-shelf/cold-open', (req, res) => {
  try {
    const book = curtainUp(req.body?.hand);
    res.status(201).json({ book: summaryOf(book) });
  } catch (err) {
    if (err instanceof StoryShelfError) { res.status(err.status).json({ error: err.message }); return; }
    console.error('[cold-open]', err);
    res.status(500).json({ error: 'The camera jammed. Try again.' });
  }
});

export default router;
