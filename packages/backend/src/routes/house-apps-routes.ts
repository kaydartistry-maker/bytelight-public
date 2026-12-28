// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { Router } from 'express';
import { appsOff, isAppOn, setAppOn } from '../services/house-apps.js';
import { readMoveIn } from '../services/move-in.js';
import { armTheaterMouth, stopTheaterMouth } from '../services/theater-mouth.js';
import type { TheaterLane } from '../services/theater-couch.js';

// The apps in this house: which are off, and which Home it opens on. A house
// that came in through the move-in screens gets the new Home; every house that
// was already lived in keeps the one it has.

const view = () => ({
  off: appsOff(),
  home: readMoveIn().finished?.how === 'wizard' ? 'rooms' as const : 'classic' as const,
});

export function createHouseAppsRoutes(): Router {
  const router = Router();

  router.get('/house-apps', (_req, res) => { res.json(view()); });

  router.put('/house-apps/:id', (req, res) => {
    const on = (req.body as { on?: unknown } | undefined)?.on;
    if (typeof on !== 'boolean') { res.status(400).json({ error: 'on must be true or false' }); return; }
    const { id } = req.params;
    if (!setAppOn(id, on)) { res.status(400).json({ error: 'That one is always on.' }); return; }
    if (id === 'theater') {
      // The one app with a clock of its own that runs between requests.
      if (isAppOn('theater')) armTheaterMouth((req.app.locals.agentService as TheaterLane | undefined) ?? null);
      else stopTheaterMouth();
    }
    res.json(view());
  });

  return router;
}
