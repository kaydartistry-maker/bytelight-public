// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Portals: the places she saves, what each one brings (on arriving, leaving,
// the Nth visit or from a date), and the visits she confirmed. One switch
// turns it all off. Where she is right now is read only when she taps "Save
// where I am" or "Move it here", and only the place's centre is kept.
//
// Background notices: with the app closed, Android's own geofencing
// tells her when she arrives at or leaves a place with "Tell me when I get
// here" on. This page shows whether that is working and why not, asks for the
// permissions only from its own button, and holds the quiet hours setting.
import React, { useCallback, useEffect, useState } from 'react';
import { MapPin, Home, Trash2 } from 'lucide-react';
import { AppShell } from '../AppShell';
import { ThemeConfig } from '../../lib/theme';
import { cn } from '../../lib/utils';
import { RADIUS_CHOICES, clientKey } from '../../lib/places';
import { placesCall, placesStyles, readPosition, type PlaceEvent, type PlaceSummary, type PlaceTrigger } from './places-ui';
import { nativeArrivals, statusLine, type ArrivalsStatus } from '../../bytelight/portals-arrivals';

interface QuietWindow { start: string; end: string; on: boolean }
interface PlacesSettings { enabled: boolean; quiet: { follow_up: QuietWindow; dnd: QuietWindow } }

interface Props {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

const TRIGGER_WORDS: Record<PlaceTrigger['kind'], string> = {
  arrive: 'Every time I arrive',
  leave: 'Every time I leave',
  visit: 'On a visit number',
  date: 'From a date',
};

function changed(): void {
  window.dispatchEvent(new Event('bytelight:places-changed'));
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function triggerLine(t: PlaceTrigger): string {
  if (t.kind === 'visit') return `On visit ${t.visit_n}${t.fired_at ? ' (shown)' : ''}`;
  if (t.kind === 'date') return `From ${t.on_date}${t.fired_at ? ' (shown)' : ''}`;
  return TRIGGER_WORDS[t.kind];
}

export function PortalsApp({ onClose, themeConfig, themeMode }: Props) {
  const s = placesStyles(themeConfig, themeMode);
  const [enabled, setEnabled] = useState(false);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [quiet, setQuiet] = useState<PlacesSettings['quiet'] | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, settings] = await Promise.all([
        placesCall<{ enabled: boolean; places: PlaceSummary[] }>(''),
        placesCall<PlacesSettings>('/settings'),
      ]);
      setEnabled(r.enabled);
      setPlaces(r.places);
      setQuiet(settings.quiet);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Portals did not load.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await load();
      changed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    }
  };

  const flip = () => run(() => placesCall('/settings', 'PUT', { enabled: !enabled }));

  return (
    <AppShell title="Portals" icon={MapPin} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      <div className={s.panel}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className={s.title}>{enabled ? 'Portals is on' : 'Portals is off'}</div>
            <div className={s.muted}>
              While bytelight is open, it checks about once a minute whether you're at a place you saved, and asks before
              counting a visit. Where you are is never sent or kept. Only the visits you confirm are saved.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Portals"
            onClick={flip}
            className={cn(s.button, 'shrink-0')}
            style={enabled ? s.primaryStyle : undefined}
          >
            {enabled ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {error && <div className={cn(s.panel, s.body)} role="alert">{error}</div>}

      {loaded && enabled && <BackgroundNotices s={s} places={places} />}
      {loaded && quiet && <QuietHours s={s} quiet={quiet} run={run} />}

      {adding ? (
        <AddPlace s={s} onDone={() => { setAdding(false); void load(); changed(); }} onCancel={() => setAdding(false)} />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={cn(s.primary, 'mb-3 w-full')} style={s.primaryStyle}>Save where I am</button>
      )}

      {loaded && places.length === 0 && !adding && (
        <div className={cn(s.panel, s.muted)}>No places yet. Stand where you want one and tap Save where I am.</div>
      )}

      {places.map((p) => (
        <PlaceCard
          key={p.id}
          s={s}
          place={p}
          enabled={enabled}
          open={open === p.id}
          onToggle={() => setOpen(open === p.id ? null : p.id)}
          run={run}
        />
      ))}
    </AppShell>
  );
}

type Styles = ReturnType<typeof placesStyles>;

/**
 * Whether background notices work on this phone, in one line, and the one
 * button that fixes what is missing. Permissions are asked for only here.
 */
function BackgroundNotices({ s, places }: { s: Styles; places: PlaceSummary[] }) {
  const [status, setStatus] = useState<ArrivalsStatus | null>(null);
  const [checked, setChecked] = useState(false);

  const refresh = useCallback(async () => {
    setStatus(await nativeArrivals.status());
    setChecked(true);
  }, []);

  useEffect(() => {
    void refresh();
    // Back from Android's settings page: read it again.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const ask = async (fn: () => Promise<ArrivalsStatus | null>) => {
    const next = await fn();
    if (next) setStatus(next);
    // The watcher hands Android the list again, now that it may be allowed.
    changed();
  };

  if (!checked) return null;
  const needsLocation = !!status && status.available && (!status.fine || !status.background);
  const needsNotices = !!status && status.available && !needsLocation && !status.notifications;

  return (
    <div className={s.panel}>
      <div className={s.title}>When the app is closed</div>
      <div className={cn('mt-1', s.muted)}>
        Your phone can tell you when you arrive at or leave a place with "Tell me when I get here" on. Android watches
        your places on the phone itself; where you are is never sent or kept. Tapping the notice opens the place here,
        and nothing is counted until you tap.
      </div>
      <div className={cn('mt-2', s.body)} role="status">{statusLine(status, places)}</div>
      {status && (
        <div className="mt-2 flex flex-wrap gap-2">
          {needsLocation && (
            <button type="button" className={s.primary} style={s.primaryStyle} onClick={() => ask(nativeArrivals.requestBackground)}>
              Allow location all the time
            </button>
          )}
          {needsNotices && (
            <button type="button" className={s.primary} style={s.primaryStyle} onClick={() => ask(nativeArrivals.requestNotifications)}>
              Allow notifications
            </button>
          )}
          <button type="button" className={s.button} onClick={() => { void nativeArrivals.openSettings(); }}>Phone settings</button>
        </div>
      )}
      {needsLocation && status?.settingsOnly && (
        <div className={cn('mt-2', s.muted)}>Android opens its own page for this. Pick "Allow all the time", then come back.</div>
      )}
      {status && status.available && (
        <div className={cn('mt-2', s.muted)}>
          If notices come late or not at all, set bytelight's battery use to Unrestricted in Phone settings.
        </div>
      )}
    </div>
  );
}

/** Her quiet hours: the one window every follow-up keeps, which Portals notices keep too. */
function QuietHours({ s, quiet, run }: { s: Styles; quiet: PlacesSettings['quiet']; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [start, setStart] = useState(quiet.follow_up.start);
  const [end, setEnd] = useState(quiet.follow_up.end);
  useEffect(() => { setStart(quiet.follow_up.start); setEnd(quiet.follow_up.end); }, [quiet.follow_up.start, quiet.follow_up.end]);
  const dirty = start !== quiet.follow_up.start || end !== quiet.follow_up.end;

  return (
    <div className={s.panel}>
      <div className={s.title}>Quiet hours</div>
      <div className="mt-2 flex items-center gap-2">
        <input className={cn(s.field, 'w-28')} type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Quiet hours start" />
        <span className={s.muted}>to</span>
        <input className={cn(s.field, 'w-28')} type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Quiet hours end" />
        {dirty && (
          <button type="button" className={s.button} onClick={() => run(() => placesCall('/settings', 'PUT', { quiet_start: start, quiet_end: end }))}>Save</button>
        )}
      </div>
      <div className={cn('mt-2', s.muted)}>
        {quiet.follow_up.on ? 'Portals notices arrive silently in these hours.' : 'No quiet hours: the same start and end means none.'}{' '}
        This is the same window as every follow-up from your companions.
      </div>
      {quiet.dnd.on && (
        <div className={cn('mt-1', s.muted)}>Do not disturb is also on, {quiet.dnd.start} to {quiet.dnd.end}.</div>
      )}
    </div>
  );
}

interface ImportRow {
  legacy_id: string; name: string; kind: 'place' | 'home'; radius_m: number; note: string | null;
  old_visits: number; status: 'new' | 'imported' | 'duplicate' | 'unusable';
  matches: { id: string; name: string } | null; reason: string | null;
}

const IMPORT_WORDS: Record<ImportRow['status'], string> = {
  new: '', imported: 'Already in Portals', duplicate: 'Looks like one you have', unusable: 'Can’t be read',
};

/** The one-time bring-over from the retired Thresholds: a preview, she picks, then it's done. */
function OldThresholds({ s, onImported }: { s: Styles; onImported: () => void }) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showing, setShowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const preview = useCallback(async () => {
    try {
      const r = await placesCall<{ rows: ImportRow[] }>('/import/thresholds');
      setRows(r.rows);
      setPicked(new Set(r.rows.filter((x) => x.status === 'new').map((x) => x.legacy_id)));
    } catch { setRows([]); }
  }, []);
  useEffect(() => { void preview(); }, [preview]);

  if (!rows) return null;
  const fresh = rows.filter((r) => r.status === 'new');
  if (fresh.length === 0 && !msg) return null;

  async function bring() {
    setBusy(true);
    try {
      const r = await placesCall<{ imported: unknown[] }>('/import/thresholds', 'POST', { ids: [...picked] });
      setMsg(`${r.imported.length} ${r.imported.length === 1 ? 'place' : 'places'} brought into Portals. The old Thresholds data and its visit log are kept as they were.`);
      setShowing(false);
      await preview();
      onImported();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'That did not save.');
    }
    setBusy(false);
  }

  return (
    <div className={s.panel}>
      <div className={s.title}>From the old Thresholds</div>
      {msg && <div className={cn(s.muted, 'mt-1')}>{msg}</div>}
      {fresh.length > 0 && !showing && (
        <>
          <div className={cn(s.muted, 'mt-1')}>
            {fresh.length} {fresh.length === 1 ? 'place you pinned there isn’t' : 'places you pinned there aren’t'} in Portals yet. Nothing comes over until you pick.
          </div>
          <button type="button" className={cn(s.button, 'mt-2')} onClick={() => setShowing(true)}>See them</button>
        </>
      )}
      {showing && (
        <div className="mt-2">
          {rows.map((r) => (
            <label key={r.legacy_id} className="flex items-start gap-2 mt-1.5">
              <input
                type="checkbox"
                disabled={r.status !== 'new'}
                checked={picked.has(r.legacy_id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(r.legacy_id); else next.delete(r.legacy_id);
                  setPicked(next);
                }}
              />
              <span className="min-w-0">
                <span className={s.body}>{r.name}</span>
                <span className={s.muted}>
                  {r.kind === 'home' ? ' · home' : ''} · {r.radius_m} m{r.old_visits ? ` · ${r.old_visits} old visits` : ''}
                  {r.status !== 'new' ? ` · ${IMPORT_WORDS[r.status]}${r.matches ? ` (${r.matches.name})` : ''}` : ''}
                </span>
                {r.note && <span className={cn(s.muted, 'block')}>{r.note}</span>}
              </span>
            </label>
          ))}
          <div className={cn(s.muted, 'mt-2')}>Visits start fresh in Portals. The old visit log stays where it is.</div>
          <div className="flex gap-1.5 mt-2">
            <button type="button" className={s.primary} style={s.primaryStyle} disabled={busy || picked.size === 0} onClick={bring}>
              Bring {picked.size} into Portals
            </button>
            <button type="button" className={s.button} onClick={() => setShowing(false)}>Not now</button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddPlace({ s, onDone, onCancel }: { s: Styles; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'place' | 'home'>('place');
  const [radius, setRadius] = useState<number>(150);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) { setMsg('Give it a name first.'); return; }
    setBusy(true);
    setMsg('Finding where you are…');
    try {
      const pos = await readPosition();
      await placesCall('', 'POST', { name, kind, radius_m: radius, note: note || undefined, lat: pos.lat, lng: pos.lng });
      onDone();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'That did not save.');
      setBusy(false);
    }
  };

  return (
    <div className={s.panel}>
      <div className={s.label}>New place</div>
      <div className="mt-2 space-y-2">
        <input className={s.field} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Name" />
        <div className="flex gap-2">
          <select className={s.field} value={kind} onChange={(e) => setKind(e.target.value as 'place' | 'home')} aria-label="Kind">
            <option value="place">A place</option>
            <option value="home">Home</option>
          </select>
          <select className={s.field} value={radius} onChange={(e) => setRadius(Number(e.target.value))} aria-label="How far it reaches">
            {RADIUS_CHOICES.map((r) => <option key={r} value={r}>{r} m around</option>)}
          </select>
        </div>
        <input className={s.field} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        <div className={s.muted}>It saves the spot you're standing on as the middle of this place.</div>
        {msg && <div className={s.muted} role="status">{msg}</div>}
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={save} className={s.primary} style={s.primaryStyle}>Save here</button>
          <button type="button" onClick={onCancel} className={s.button}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function PlaceCard({ s, place, enabled, open, onToggle, run }: {
  s: Styles; place: PlaceSummary; enabled: boolean; open: boolean; onToggle: () => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const Icon = place.kind === 'home' ? Home : MapPin;
  const [name, setName] = useState(place.name);
  const [note, setNote] = useState(place.note ?? '');
  const [events, setEvents] = useState<PlaceEvent[] | null>(null);
  const [sure, setSure] = useState(false);
  const id = encodeURIComponent(place.id);

  useEffect(() => { setName(place.name); setNote(place.note ?? ''); }, [place.name, place.note]);

  const loadEvents = useCallback(async () => {
    try {
      const r = await placesCall<{ events: PlaceEvent[] }>(`/${id}/events?limit=10`);
      setEvents(r.events);
    } catch {
      setEvents([]);
    }
  }, [id]);

  useEffect(() => { if (open) void loadEvents(); }, [open, loadEvents, place.visits, place.here]);

  const patch = (body: Record<string, unknown>) => run(() => placesCall(`/${id}`, 'PATCH', body));
  const mark = (kind: 'arrive' | 'leave') => run(() => placesCall(`/${id}/events`, 'POST', { kind, client_key: clientKey(place.id, kind) }));

  return (
    <div className={s.panel}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        <Icon size={16} className={s.colors.textMuted} />
        <span className={cn(s.title, 'min-w-0 flex-1 truncate')}>{place.name}</span>
        {place.here && <span className={s.chip}>Here</span>}
        <span className={s.muted}>{place.visits === 1 ? '1 visit' : `${place.visits} visits`}</span>
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className={s.body}>Tell me when I get here</div>
              <div className={s.muted}>A notice on your phone when you arrive or leave, even with the app closed.</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={place.notify !== false}
              aria-label="Tell me when I get here"
              onClick={() => void patch({ notify: place.notify === false })}
              className={cn(s.button, 'shrink-0')}
              style={place.notify !== false ? s.primaryStyle : undefined}
            >
              {place.notify !== false ? 'On' : 'Off'}
            </button>
          </div>
          <div className="space-y-2">
            <input className={s.field} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== place.name) void patch({ name }); }} aria-label="Name" maxLength={80} />
            <input className={s.field} value={note} placeholder="Note (optional)" onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (place.note ?? '')) void patch({ note }); }} aria-label="Note" />
            <div className="flex gap-2">
              <select className={s.field} value={place.kind} onChange={(e) => void patch({ kind: e.target.value })} aria-label="Kind">
                <option value="place">A place</option>
                <option value="home">Home</option>
              </select>
              <select className={s.field} value={place.radius_m} onChange={(e) => void patch({ radius_m: Number(e.target.value) })} aria-label="How far it reaches">
                {[...new Set([...RADIUS_CHOICES, place.radius_m])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r} m around</option>)}
              </select>
            </div>
            <button type="button" className={s.button} onClick={() => run(async () => { const pos = await readPosition(); return placesCall(`/${id}`, 'PATCH', { lat: pos.lat, lng: pos.lng }); })}>
              Move it to where I am
            </button>
          </div>

          <div>
            <div className={s.label}>What it brings</div>
            {place.triggers.length === 0 && <div className={cn('mt-1', s.muted)}>Nothing yet.</div>}
            <ul className="mt-1 space-y-1">
              {place.triggers.map((t) => (
                <li key={t.id} className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className={s.muted}>{triggerLine(t)}</div>
                    <div className={s.body}>{t.message}</div>
                  </div>
                  <button type="button" aria-label="Remove" className={cn('p-1', s.colors.textMuted)} onClick={() => run(() => placesCall(`/triggers/${encodeURIComponent(t.id)}`, 'DELETE'))}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
            <AddTrigger s={s} onAdd={(body) => run(() => placesCall(`/${id}/triggers`, 'POST', body))} />
          </div>

          <div>
            <div className={s.label}>Visits</div>
            {enabled ? (
              <div className="mt-1 flex gap-2">
                {place.here
                  ? <button type="button" className={s.button} onClick={() => mark('leave')}>I left</button>
                  : <button type="button" className={s.button} onClick={() => mark('arrive')}>I'm here</button>}
              </div>
            ) : (
              <div className={cn('mt-1', s.muted)}>Turn Portals on to count a visit.</div>
            )}
            {events && events.length > 0 && (
              <ul className="mt-2 space-y-1">
                {events.map((e) => (
                  <li key={e.id} className="flex items-center gap-2">
                    <span className={cn(s.muted, 'flex-1')}>{e.kind === 'arrive' ? 'Arrived' : 'Left'} {when(e.at)}</span>
                    <button type="button" className={s.button} onClick={() => run(() => placesCall(`/events/${encodeURIComponent(e.id)}`, 'DELETE'))}>Take back</button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {sure ? (
            <div className="space-y-2">
              <div className={s.body}>Delete {place.name}, what it brings, and its {place.visits === 1 ? 'one visit' : `${place.visits} visits`}?</div>
              <div className="flex gap-2">
                <button type="button" className={s.primary} style={s.primaryStyle} onClick={() => run(() => placesCall(`/${id}`, 'DELETE'))}>Delete it</button>
                <button type="button" className={s.button} onClick={() => setSure(false)}>Keep it</button>
              </div>
            </div>
          ) : (
            <button type="button" className={s.button} onClick={() => setSure(true)}>Delete this place</button>
          )}
        </div>
      )}
    </div>
  );
}

function AddTrigger({ s, onAdd }: { s: Styles; onAdd: (body: Record<string, unknown>) => Promise<void> }) {
  const [kind, setKind] = useState<PlaceTrigger['kind']>('arrive');
  const [message, setMessage] = useState('');
  const [visit, setVisit] = useState('3');
  const [day, setDay] = useState('');

  const add = async () => {
    if (!message.trim()) return;
    const body: Record<string, unknown> = { kind, message };
    if (kind === 'visit') body.visit_n = Number(visit);
    if (kind === 'date') body.on_date = day;
    await onAdd(body);
    setMessage('');
  };

  return (
    <div className="mt-2 space-y-2">
      <div className="flex gap-2">
        <select className={s.field} value={kind} onChange={(e) => setKind(e.target.value as PlaceTrigger['kind'])} aria-label="When">
          {(Object.keys(TRIGGER_WORDS) as PlaceTrigger['kind'][]).map((k) => <option key={k} value={k}>{TRIGGER_WORDS[k]}</option>)}
        </select>
        {kind === 'visit' && <input className={s.field} type="number" min={1} value={visit} onChange={(e) => setVisit(e.target.value)} aria-label="Visit number" />}
        {kind === 'date' && <input className={s.field} type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="From this day" />}
      </div>
      <input className={s.field} placeholder="What it says" value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Message" />
      <button type="button" className={s.button} onClick={add}>Add</button>
    </div>
  );
}
