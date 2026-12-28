// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// places — her phone's side, signed in (services/db/places.ts).
// Portals on the phone; one module underneath.
//
//   GET    /                     every saved place with its triggers, visits and whether she's there
//   GET    /settings             { enabled, quiet: { follow_up, dnd } }
//   PUT    /settings             { enabled?, quiet_start?, quiet_end? }  the one switch, and the
//                                follow-up quiet hours (the intentions' own)
//   GET    /watch                what the phone watches, with quiet hours and the days work is
//                                booked (empty places when switched off)
//   POST   /                     { name, lat, lng, radius_m?, kind?, note?, notify? }
//   PATCH  /:id                  any of those; lat and lng move it together
//   DELETE /:id                  the place, its triggers and its events
//   POST   /:id/triggers         { kind: arrive|leave|visit|date, message, visit_n?, on_date? }
//   PATCH  /triggers/:tid
//   DELETE /triggers/:tid
//   GET    /:id/preview?kind=    what arriving or leaving would bring; stores nothing
//   POST   /:id/events           { kind, client_key?, at? }  she confirmed it
//   GET    /:id/events           what she confirmed there, newest first
//   DELETE /events/:eid          take one back
//
// Her position is never sent here and nothing here takes one, except a
// place's own centre when she saves or moves it.

import { isAppOn } from '../services/house-apps.js';
import { Router, type Response } from 'express';
import { authMiddleware } from '../middleware/auth.js';
import {
  PlaceError, listPlaces, placesEnabled, placesSettings, setPlacesSettings, watchList, createPlace, updatePlace, deletePlace,
  addTrigger, updateTrigger, deleteTrigger, previewPlace, confirmPlaceEvent, listEvents, deleteEvent,
} from '../services/db/places.js';

/** The routes alone, for tests; the default export puts sign-in in front. */
export const placesRoutes = Router();
const router = placesRoutes;

function send(res: Response, fn: () => unknown, status = 200): void {
  try {
    res.status(status).json(fn());
  } catch (err) {
    if (err instanceof PlaceError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
}

const body = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? b as Record<string, unknown> : {});

router.get('/', (_req, res) => send(res, () => ({ enabled: placesEnabled(), places: listPlaces() })));
router.get('/settings', (_req, res) => send(res, () => placesSettings()));
router.put('/settings', (req, res) => send(res, () => setPlacesSettings(body(req.body))));
// Turned off, the phone is handed nothing to watch, and Android drops its copy.
router.get('/watch', (_req, res) => send(res, () => (isAppOn('portals') ? watchList() : { ...watchList(), enabled: false, places: [] })));

// Static paths before /:id, so 'triggers' and 'events' are never read as ids.
router.patch('/triggers/:tid', (req, res) => send(res, () => updateTrigger(String(req.params.tid), body(req.body))));
router.delete('/triggers/:tid', (req, res) => send(res, () => deleteTrigger(String(req.params.tid))));
router.delete('/events/:eid', (req, res) => send(res, () => deleteEvent(String(req.params.eid))));

router.post('/', (req, res) => send(res, () => createPlace(body(req.body)), 201));
router.patch('/:id', (req, res) => send(res, () => updatePlace(String(req.params.id), body(req.body))));
router.delete('/:id', (req, res) => send(res, () => deletePlace(String(req.params.id))));
router.post('/:id/triggers', (req, res) => send(res, () => addTrigger(String(req.params.id), body(req.body)), 201));
router.get('/:id/preview', (req, res) => send(res, () => previewPlace(String(req.params.id), req.query.kind)));
router.post('/:id/events', (req, res) => send(res, () => confirmPlaceEvent(String(req.params.id), body(req.body)), 201));
router.get('/:id/events', (req, res) => send(res, () => ({ events: listEvents(String(req.params.id), Number(req.query.limit) || 50) })));

const signedIn = Router();
signedIn.use(authMiddleware, placesRoutes);
export default signedIn;
