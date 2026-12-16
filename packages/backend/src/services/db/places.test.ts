// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// places (Portals): the one switch, saved places, triggers
// that fire every time or once, previews that store nothing, confirmed events
// only, and the companions' names-only view. House time is UTC here.
// Made-up places only.
import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

delete process.env.TZ;
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'places-')), 'no-config.yaml'));
const { initDb, getDb } = await import('./init.js');
const places = await import('./places.js');

const NOW = new Date('2026-12-14T15:00:00Z');
const count = (table: string) => (getDb().prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

before(() => {
  initDb(join(mkdtempSync(join(tmpdir(), 'places-db-')), 'test.db'));
});

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM place_events; DELETE FROM place_triggers; DELETE FROM saved_places;');
  db.prepare("DELETE FROM config WHERE key = 'places.enabled'").run();
});

const studio = () => places.createPlace({ name: 'Test Studio', lat: 10.5, lng: -20.25, radius_m: 200 });

describe('the switch', () => {
  it('is off until she turns it on, and off means nothing to watch and nothing to confirm', () => {
    const p = studio();
    assert.equal(places.placesEnabled(), false);
    { const w = places.watchList(NOW); assert.equal(w.enabled, false); assert.deepEqual(w.places, []); assert.deepEqual(w.work_days, []); }
    assert.throws(() => places.previewPlace(p.id, 'arrive', NOW), /switched off/);
    assert.throws(() => places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW), /switched off/);
    assert.equal(count('place_events'), 0);
    // Her saved places stay and can still be named, edited and listed.
    assert.equal(places.updatePlace(p.id, { name: 'Renamed Studio' }).name, 'Renamed Studio');
    assert.equal(places.listPlaces().length, 1);
  });

  it('on hands the phone only what it needs to notice an arrival', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const w = places.watchList();
    assert.equal(w.enabled, true);
    assert.deepEqual(Object.keys(w.places[0]).sort(), ['here', 'id', 'kind', 'lat', 'lng', 'name', 'notify', 'radius_m']);
    assert.equal(w.places[0].id, p.id);
    assert.throws(() => places.setPlacesEnabled('yes'), /true or false/);
  });
});

describe('saved places', () => {
  it('checks what it is given', () => {
    assert.throws(() => places.createPlace({ lat: 1, lng: 1 }), /name is required/);
    assert.throws(() => places.createPlace({ name: 'X', lat: 91, lng: 1 }), /lat must be/);
    assert.throws(() => places.createPlace({ name: 'X', lat: 1, lng: 1, radius_m: 10 }), /radius_m/);
    assert.throws(() => places.createPlace({ name: 'X', lat: 1, lng: 1, kind: 'set' }), /kind must be/);
    const home = places.createPlace({ name: 'Home', lat: 1, lng: 1, kind: 'home' });
    assert.equal(home.radius_m, 150);
    assert.throws(() => places.updatePlace(home.id, { lat: 2 }), /both lat and lng/);
    assert.equal(places.updatePlace(home.id, { lat: 2, lng: 3 }).lat, 2);
  });

  it('deleting a place takes its triggers and every confirmed event with it', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    places.addTrigger(p.id, { kind: 'arrive', message: 'Hello again.' });
    places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW);
    places.confirmPlaceEvent(p.id, { kind: 'leave' }, NOW);
    assert.deepEqual(places.deletePlace(p.id), { deleted: p.id, events: 2 });
    assert.equal(count('place_events'), 0);
    assert.equal(count('place_triggers'), 0);
  });
});

describe('arriving and leaving', () => {
  it('a preview stores nothing; confirming stores one event with no position in it', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const pre = places.previewPlace(p.id, 'arrive', NOW);
    assert.equal(pre.visit, 1);
    assert.equal(count('place_events'), 0);
    const r = places.confirmPlaceEvent(p.id, { kind: 'arrive', client_key: 'k1' }, NOW);
    assert.equal(r.visit, 1);
    assert.deepEqual(Object.keys(r.event).sort(), ['at', 'client_key', 'created_at', 'id', 'kind', 'place_id']);
    // The same tap sent twice is one event.
    const again = places.confirmPlaceEvent(p.id, { kind: 'arrive', client_key: 'k1' }, NOW);
    assert.equal(again.duplicate, true);
    assert.equal(count('place_events'), 1);
    assert.equal(places.listPlaces()[0].here, true);
    places.confirmPlaceEvent(p.id, { kind: 'leave' }, NOW);
    assert.equal(places.listPlaces()[0].here, false);
    assert.throws(() => places.confirmPlaceEvent(p.id, { kind: 'arrive', at: '2027-01-01T00:00:00Z' }, NOW), /future/);
  });

  it('she can take an event back', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const r = places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW);
    places.deleteEvent(r.event.id);
    assert.equal(places.visitCount(p.id), 0);
    assert.throws(() => places.deleteEvent(r.event.id), /No such event/);
  });
});

describe('triggers', () => {
  it('arrive and leave speak every time', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    places.addTrigger(p.id, { kind: 'arrive', message: 'Kit check.' });
    places.addTrigger(p.id, { kind: 'leave', message: 'Got everything?' });
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW).prompts.map((x) => x.text), ['Kit check.']);
      assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'leave' }, NOW).prompts.map((x) => x.text), ['Got everything?']);
    }
  });

  it('the Nth visit speaks once, on that visit; the preview shows it without using it up', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    places.addTrigger(p.id, { kind: 'visit', visit_n: 2, message: 'Second time here.' });
    assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW).prompts, []);
    assert.equal(places.previewPlace(p.id, 'arrive', NOW).prompts[0]?.text, 'Second time here.');
    assert.equal(places.previewPlace(p.id, 'arrive', NOW).prompts[0]?.text, 'Second time here.');
    assert.equal(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW).prompts[0]?.text, 'Second time here.');
    assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW).prompts, []);
    assert.throws(() => places.addTrigger(p.id, { kind: 'visit', message: 'x' }), /visit_n/);
  });

  it('a date speaks on her first arrival on or after it, once; editing arms it again', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const t = places.addTrigger(p.id, { kind: 'date', on_date: '2026-12-15', message: 'Happy day.' });
    assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW).prompts, []);
    const later = new Date('2026-12-16T12:00:00Z');
    assert.equal(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, later).prompts[0]?.text, 'Happy day.');
    assert.deepEqual(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, later).prompts, []);
    places.updateTrigger(t.id, { message: 'Happy day, again.' });
    assert.equal(places.confirmPlaceEvent(p.id, { kind: 'arrive' }, later).prompts[0]?.text, 'Happy day, again.');
    assert.throws(() => places.addTrigger(p.id, { kind: 'date', on_date: '15/12', message: 'x' }), /on_date/);
  });
});

describe('hooks', () => {
  it('another module adds prompts; a broken one is skipped', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const seen: Array<{ kind: string; visit: number; confirmed: boolean }> = [];
    places.registerPlaceHook('test-a', (m) => { seen.push({ kind: m.kind, visit: m.visit, confirmed: m.confirmed }); return [{ source: 'test', kind: 'hello', text: `Visit ${m.visit}` }]; });
    places.registerPlaceHook('test-b', () => { throw new Error('boom'); });
    const pre = places.previewPlace(p.id, 'arrive', NOW);
    assert.deepEqual(pre.prompts.map((x) => x.text), ['Visit 1']);
    const r = places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW);
    assert.deepEqual(r.prompts.map((x) => x.text), ['Visit 1']);
    assert.deepEqual(seen, [{ kind: 'arrive', visit: 1, confirmed: false }, { kind: 'arrive', visit: 1, confirmed: true }]);
    places.registerPlaceHook('test-a', () => []);
    places.registerPlaceHook('test-b', () => []);
  });

  it('companions get names and visit counts only', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    places.confirmPlaceEvent(p.id, { kind: 'arrive' }, NOW);
    assert.deepEqual(places.placeNames(), [{ id: p.id, name: 'Test Studio', kind: 'place', visits: 1 }]);
  });
});

describe('background notices', () => {
  beforeEach(() => {
    getDb().prepare("DELETE FROM config WHERE key IN ('intentions.quiet_start', 'intentions.quiet_end', 'dnd_enabled')").run();
    places.registerWorkDays(null);
  });

  it('each place has "Tell me when I get here", on unless she turns it off', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    assert.equal(p.notify, true);
    assert.equal(places.updatePlace(p.id, { notify: false }).notify, false);
    assert.equal(places.watchList(NOW).places[0].notify, false);
    assert.equal(places.updatePlace(p.id, { name: 'Renamed Studio' }).notify, false, 'another change keeps her choice');
    assert.equal(places.updatePlace(p.id, { notify: true }).notify, true);
    assert.throws(() => places.updatePlace(p.id, { notify: 'yes' }), /notify must be true or false/);
    assert.equal(places.createPlace({ name: 'Quiet Corner', lat: 1, lng: 2, notify: false }).notify, false);
  });

  it('the watch list carries the house zone, both quiet windows and the days work is booked', () => {
    places.setPlacesEnabled(true);
    const p = studio();
    const asked: Array<[string, number]> = [];
    places.registerWorkDays((from, days) => { asked.push([from, days]); return [{ date: '2026-12-16', place_ids: [p.id] }]; });
    const w = places.watchList(NOW);
    assert.equal(w.zone, 'UTC');
    assert.deepEqual(w.quiet.follow_up, { start: '03:00', end: '09:00', on: true });
    assert.equal(w.quiet.dnd.on, false);
    assert.deepEqual(w.work_days, [{ date: '2026-12-16', place_ids: [p.id] }]);
    assert.deepEqual(asked, [['2026-12-14', places.WORK_DAYS_AHEAD]]);
  });

  it('a work-days source that breaks leaves the watch list working', () => {
    places.setPlacesEnabled(true);
    studio();
    places.registerWorkDays(() => { throw new Error('boom'); });
    const w = places.watchList(NOW);
    assert.equal(w.places.length, 1);
    assert.deepEqual(w.work_days, []);
  });

  it('settings show and change the follow-up quiet hours, shared with follow-ups', () => {
    assert.deepEqual(places.placesSettings().quiet.follow_up, { start: '03:00', end: '09:00', on: true });
    const s = places.setPlacesSettings({ quiet_start: '01:30', quiet_end: '06:00' });
    assert.deepEqual(s.quiet.follow_up, { start: '01:30', end: '06:00', on: true });
    assert.equal(s.enabled, false, 'changing quiet hours leaves the switch alone');
    assert.equal(getDb().prepare("SELECT value FROM config WHERE key = 'intentions.quiet_start'").pluck().get(), '01:30');
    assert.equal(places.setPlacesSettings({ quiet_start: '06:00' }).quiet.follow_up.on, false, 'the same start and end means no quiet hours');
    assert.throws(() => places.setPlacesSettings({ quiet_end: '25:00' }), /time like 03:00/);
    assert.throws(() => places.setPlacesSettings({}), /Send enabled/);
    assert.equal(places.setPlacesSettings({ enabled: true }).enabled, true);
  });
});
