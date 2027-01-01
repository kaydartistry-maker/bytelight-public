// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Toys: a night page with the level drawn on it. Android holds the toy, the
// limits, every end time, whatever plays, and STOP (its pill floats above this
// page). Nothing here decides anything: it asks Android, and draws what Android
// says. On any other screen it draws what the phone told the house.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Battery, Hand, Vibrate } from 'lucide-react';
import { partFor, playFromDrawing, type ToyPartName, type ToyPattern, type ToyPhase, type ToyTarget } from '@bytelight/shared';
import { AppShell } from '../AppShell';
import { ThemeConfig } from '../../lib/theme';
import { cn } from '../../lib/utils';
import { Toys, toysHere, toysMissing, type OneToy, type ToyState } from '../../bytelight/toys';
import { toyBridge } from '../../bytelight/socket';
import { placesStyles } from '../portals/places-ui';
import { NightCanvas, type Live } from './NightCanvas';
import { KeepIt, readSketches, Sketches } from './Sketches';
import { ToySettings, type Run, type Styles } from './ToySettings';
import { blocker, clock, elsewhereLine, partName, problemLine, sceneLine, stopLine } from './toy-words';
import { readToys, useToys } from './useToys';

interface Props {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

/** What is worth a new page. Levels and countdowns go to the drawing alone. */
const shape = (st: ToyState): string => JSON.stringify({
  ...st, now: 0, running: { active: st.running.active, on: st.running.level > 0 },
  control: { ...st.control, msLeft: 0 }, play: st.play ? { ...st.play, msIn: 0, msLeft: 0 } : null,
  toys: st.toys?.map((t) => ({ ...t, doing: t.doing.map((d) => ({ part: d.part, title: d.title })) })),
});

export function ToysApp({ onClose, themeConfig, themeMode }: Props) {
  const s: Styles = {
    ...placesStyles(themeConfig, themeMode),
    // Its cards are sheets of the same paper, without a frame.
    panel: 'mb-3 rounded-2xl p-4 [&_*]:![text-shadow:none] bg-[color-mix(in_srgb,var(--bytelight-page)_88%,var(--bytelight-accent))]',
  };
  const missing = toysMissing();
  const [state, setState] = useState<ToyState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sketches, setSketches] = useState<ToyPattern[]>([]);
  const { view, companions } = useToys();
  const live = useRef<Live>({ level: 0, playing: null });

  const heard = useCallback((next: ToyState, always = false) => {
    const at = performance.now();
    const { play } = next;
    live.current = {
      level: next.running.level,
      playing: play ? { play, since: at - play.msIn, ends: at + play.msLeft, came: play.came, scale: play.scale } : null,
    };
    setState((was) => (always || !was || shape(was) !== shape(next) ? next : was));
  }, []);

  useEffect(() => {
    void readToys().catch(() => {});
    if (missing) return;
    let gone = false;
    const read = () => { void Toys.getState().then((next) => { if (!gone) heard(next, true); }).catch(() => {}); };
    const listening = Toys.addListener('state', (next) => { if (!gone) heard(next); });
    read();
    // Opening this page looks for her toy right away.
    void Toys.wake().then((next) => { if (!gone) heard(next, true); }).catch(read);
    // Coming back from Android's settings, and the countdowns.
    document.addEventListener('visibilitychange', read);
    const tick = window.setInterval(() => { if (!document.hidden) read(); }, 1000);
    return () => {
      gone = true;
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', read);
      void listening.then((l) => l.remove()).catch(() => {});
    };
  }, [missing, heard]);

  // Another screen only has what the house was told.
  useEffect(() => { if (missing) live.current = { level: view?.running?.strength ?? 0, playing: null }; }, [missing, view]);

  const readShelf = useCallback(() => { void readSketches().then(setSketches).catch(() => {}); }, []);
  useEffect(readShelf, [readShelf, state?.play?.title]);

  const run = useCallback<Run>(async (work) => {
    setError(null);
    try {
      const next = await work();
      if (next) heard(next, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work.');
    }
  }, [heard]);

  const stuck = blocker(missing, state);
  const ready = state?.toy?.link === 'ready';
  const here = state ? toysHere(state) : [];
  const [picked, setPicked] = useState<ToyTarget>({});
  // A toy that left, or a part it never had, is nothing to aim at.
  const aim = here.some((t) => (!picked.toy || t.name === picked.toy) && (!picked.part || t.parts.some((p) => p.part === picked.part))) ? picked : {};
  const { onHand, stay, setStay, drawn, setDrawn } = useHand(state, aim);
  const scene = state ? sceneLine(state) : null;
  const said = error ?? (state ? problemLine(state.problem) ?? stopLine(state.stop) : null);
  const open = !!state?.control.open;
  const playing = state?.play ?? null;
  const kept = !!playing?.title && sketches.some((p) => p.name === playing.title);

  const playSketch = (p: ToyPattern) => run(async () => {
    if (!state?.control.open) {
      if (!(await Toys.turnOn()).said) return;
      // Control opens a moment after the yes, once Android's STOP is up.
      for (let i = 0; i < 20 && !(await Toys.getState()).control.open; i++) await new Promise((r) => setTimeout(r, 100));
    }
    // One made for turning turns, on a toy that can. Unless a part is picked here.
    const part = aim.part ?? partFor(p.part, here.filter((t) => !aim.toy || t.name === aim.toy).map((t) => ({ parts: t.parts.map((one) => one.part) })));
    const { result } = await Toys.play({ phases: p.phases, repeat: p.repeat, title: p.name, ...aim, ...(part ? { part } : {}) });
    if (result !== 'sent') throw new Error("It didn't start. Try once more.");
  });

  // With several, the one that will give up first.
  const charges = (missing ? view?.toys ?? [] : here).map((t) => t.battery).filter((b): b is number => b !== null);
  const battery = charges.length ? Math.min(...charges) : view?.battery ?? null;
  const title = missing ? (view?.running ? `${view.running.by ?? 'You'}${view.running.by ? ' is' : ' are'} playing` : view?.control ? `${view.control.name} has control` : view?.toy ? 'Quiet' : 'Your phone has the toy') : scene?.title ?? '';
  const under = missing
    ? (view && (elsewhereLine(view) ?? (view.running ? `${view.running.title ? `${view.running.title}, ` : ''}up to ${clock(view.running.msLeft)}` : view.control ? (view.control.msLeft === null ? 'Until you take it back' : `${clock(view.control.msLeft)} left`) : null))) ?? 'Connecting, control and limits are on this page in the Android app.'
    : scene?.under ?? '';

  return (
    <AppShell
      title="Toys" icon={Vibrate} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}
      headerRight={battery !== null && (missing ? view?.toy : ready) ? (
        <span className={cn(s.muted, 'flex items-center gap-1 pr-1 tabular-nums')} aria-label={`Battery ${battery} percent`}><Battery size={15} />{battery}%</span>
      ) : undefined}
      bodyClassName="px-3 pt-2 pb-28"
    >
      <NightCanvas
        live={live} ceiling={state?.limits.level ?? view?.limits?.strength ?? 8} mode={themeMode}
        themeKey={`${themeConfig.id} ${s.colors.accent} ${s.colors.pageBg}`} awake={state ? open : !!view?.control}
        onHand={open && ready && state?.plays ? onHand : undefined}
        label={`${title}. ${under}`}
      />

      <div className="px-1 pt-4">
        <h2 className={cn('text-2xl leading-tight', s.colors.textMain)} style={{ fontFamily: 'var(--font-heading, inherit)' }}>{title}</h2>
        <p className={cn('mt-1 text-sm tabular-nums', s.colors.textMuted)}>{under}</p>
        {said && <p role="alert" className={cn('mt-2 text-sm', s.colors.textMain)}>{said}</p>}
      </div>

      {!missing && stuck && <Stuck s={s} stuck={stuck} busy={!!state?.starting} run={run} />}
      {missing === 'old-app' && <UpdateApp s={s} line="This app is from before Toys." />}
      {missing && view && !view.hasToken && <p className={cn(s.muted, 'px-1 pt-3')}>No developer token yet. Save your own in Settings, Secrets.</p>}

      {state && !stuck && (
        <>
          {!ready && <Find s={s} state={state} run={run} />}
          {ready && state.plays && !state.toys && <UpdateApp s={s} line="This app holds one toy, and control still runs on a timer in it." />}
          {ready && state.toys && <Aim s={s} toys={here} aim={aim} onAim={setPicked} />}
          {ready && !state.plays && <UpdateApp s={s} line="This app is from before plays: it only knows one level for a while, and your finger can't draw yet." />}
          {ready && <Consent s={s} state={state} people={companions} run={run} />}
          {ready && state.toys && <Another s={s} state={state} run={run} />}
          {ready && open && state.plays && (
            <button type="button" role="switch" aria-checked={stay} onClick={() => setStay(!stay)} className={cn('mt-2 flex min-h-11 w-full items-center gap-3 px-1 text-left text-sm', s.colors.textMain)}>
              <Hand size={16} style={{ color: s.colors.accent }} />
              <span className="flex-1">Stay where I let go</span>
              <span className="relative h-6 w-10 rounded-full transition-colors" style={{ background: stay ? s.colors.accent : 'color-mix(in srgb, var(--bytelight-text) 22%, transparent)' }}>
                <span className="absolute top-1 h-4 w-4 rounded-full bg-white transition-transform" style={{ transform: `translateX(${stay ? 20 : 4}px)` }} />
              </span>
            </button>
          )}
          {ready && open && playing && !kept && (playing.by || playing.phases.length > 1) && (
            <KeepIt key="playing" s={s} what="Keep what's playing" phases={playing.phases} repeat={playing.repeat} part={playing.part} onKept={readShelf} onError={setError} />
          )}
          {drawn && !playing && <KeepIt key="drawn" s={s} what="Keep what you just drew" phases={drawn} repeat={0} part={aim.part} onKept={() => { setDrawn(null); readShelf(); }} onError={setError} />}
        </>
      )}

      <Sketches
        s={s} sketches={sketches} people={companions} playing={state ? playing?.title ?? null : view?.running?.title ?? null}
        canPlay={!missing && !!ready && !!state?.plays} onPlay={(p) => void playSketch(p)} onChanged={readShelf} onError={setError}
      />
      {state && !stuck && <ToySettings s={s} state={state} run={run} />}
    </AppShell>
  );
}

/** The one obvious button. Giving control still ends on Android's own prompt. */
function Consent({ s, state, people, run }: { s: Styles; state: ToyState; people: Array<{ id: string; name: string }>; run: Run }) {
  const { control, limits } = state;
  const big = 'min-h-[54px] w-full rounded-2xl px-4 text-base font-semibold transition-transform active:scale-[0.985] disabled:opacity-50';
  const give = (who: { id: string; name: string }) => run(async () => { await toyBridge()?.give(who); });
  if (control.open) {
    return (
      <div className="mt-4">
        <button type="button" className={big} style={control.companionId ? s.primaryStyle : { background: 'color-mix(in srgb, var(--bytelight-accent) 20%, var(--bytelight-page))', color: 'var(--bytelight-text)' }} onClick={() => void run(() => Toys.stop())}>
          {control.companionId ? 'Take it back' : 'Put it away'}
        </button>
        {!control.companionId && people.map((who) => (
          <button key={who.id} type="button" className={cn('mt-1 min-h-11 w-full text-sm font-medium', s.colors.textMain)} onClick={() => void give(who)}>Let {who.name} play instead</button>
        ))}
        {control.companionId && state.plays && limits.commandSeconds <= 60 && (
          <div className={cn('mt-3 flex items-center gap-3 px-1 text-sm', s.colors.textMuted)}>
            <span className="flex-1">What {control.name} plays goes on for {limits.commandSeconds} seconds at a time.</span>
            <button type="button" className={cn(s.button, 'min-h-11 shrink-0')} onClick={() => void run(() => Toys.setLimits({ commandSeconds: 180 }))}>Give 3 minutes</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="mt-4">
      {people.map((who, i) => (
        <button key={who.id} type="button" disabled={!control.canOpen} className={cn(big, i > 0 && 'mt-2')} style={s.primaryStyle} onClick={() => void give(who)}>Let {who.name} play</button>
      ))}
      <button type="button" disabled={!control.canOpen} className={cn('mt-1 min-h-11 w-full text-sm font-medium disabled:opacity-50', s.colors.textMain)} onClick={() => void run(() => Toys.turnOn())}>Just me</button>
    </div>
  );
}

function Find({ s, state, run }: { s: Styles; state: ToyState; run: Run }) {
  const connecting = state.toy?.link === 'connecting';
  const several = (state.knownToys?.length ?? 1) > 1;
  const pick = !state.known || state.letGo;
  if (!pick) return <p className={cn(s.muted, 'px-1 pt-3')}>If it doesn't come, another app may be holding it.</p>;
  return (
    <div className="mt-4">
      {state.known && (
        <button type="button" disabled={connecting} className="min-h-[54px] w-full rounded-2xl text-base font-semibold disabled:opacity-50" style={s.primaryStyle} onClick={() => void run(() => Toys.wake({ again: true }))}>Call {several ? 'them' : 'it'} back</button>
      )}
      {state.found.map((toy) => (
        <button key={toy.id} type="button" disabled={connecting} className="mb-2 min-h-[54px] w-full rounded-2xl text-base font-semibold disabled:opacity-50" style={s.primaryStyle} onClick={() => void run(() => Toys.connect({ id: toy.id }))}>Connect {toy.name}</button>
      ))}
      <button type="button" disabled={state.searching || connecting} className={cn('mt-1 min-h-11 w-full text-sm font-medium disabled:opacity-60', s.colors.textMain)} onClick={() => void run(() => Toys.search())}>
        {state.searching ? 'Looking around…' : state.known ? 'Look for another toy' : 'Look for toys'}
      </button>
      {!state.known && <p className={cn(s.muted, 'px-1 pt-1')}>{state.toys ? 'Most Lovense toys work, and you can add more later.' : 'This works with a Lush 4 for now.'} Disconnect it from Lovense Remote and any other app first. After this one time it connects by itself.</p>}
    </div>
  );
}

/** Which toy a finger, a sketch and a level go to. Only there when there is something to choose. */
function Aim({ s, toys, aim, onAim }: { s: Styles; toys: OneToy[]; aim: ToyTarget; onAim: (aim: ToyTarget) => void }) {
  const chosen = aim.toy ? toys.filter((t) => t.name === aim.toy) : toys;
  const parts = [...new Map(chosen.flatMap((t) => t.parts).filter((p) => p.top > 0).map((p) => [p.part, p])).keys()];
  if (toys.length < 2 && parts.length < 2) return null;
  const chip = (on: boolean) => ({
    className: 'min-h-11 max-w-full truncate rounded-full px-4 text-sm font-medium', 'aria-pressed': on,
    style: on ? s.primaryStyle : { background: 'color-mix(in srgb, var(--bytelight-accent) 14%, var(--bytelight-page))', color: 'var(--bytelight-text)' },
  });
  return (
    <div className="mt-3 space-y-2" role="group" aria-label="What moves">
      {toys.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" {...chip(!aim.toy)} onClick={() => onAim({})}>All</button>
          {toys.map((t) => <button key={t.id} type="button" {...chip(aim.toy === t.name)} onClick={() => onAim({ toy: t.name })}>{t.name}</button>)}
        </div>
      )}
      {parts.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {parts.map((part: ToyPartName) => (
            <button key={part} type="button" {...chip(aim.part === part)} onClick={() => onAim({ ...(aim.toy ? { toy: aim.toy } : {}), ...(aim.part === part ? {} : { part }) })}>{partName(part)}</button>
          ))}
        </div>
      )}
      {toys.filter((t) => !t.answers).map((t) => <p key={t.id} className={cn(s.muted, 'px-1')}>{t.name} isn't answering, so nothing starts on it.</p>)}
    </div>
  );
}

/** One is here already, and there may be more. */
function Another({ s, state, run }: { s: Styles; state: ToyState; run: Run }) {
  const connecting = !!state.toys?.some((t) => t.link !== 'ready');
  const moving = state.running.level > 0 || !!state.play;
  return (
    <div className="mt-1">
      {state.found.map((toy) => (
        <button key={toy.id} type="button" disabled={connecting} className="mt-2 min-h-[54px] w-full rounded-2xl text-base font-semibold disabled:opacity-50" style={s.primaryStyle} onClick={() => void run(() => Toys.connect({ id: toy.id }))}>Connect {toy.name}</button>
      ))}
      <button type="button" disabled={state.searching || connecting || moving} className={cn('min-h-11 w-full text-sm font-medium disabled:opacity-60', s.colors.textMain)} onClick={() => void run(() => Toys.search())}>
        {state.searching ? 'Looking around…' : connecting ? 'Connecting…' : 'Look for another toy'}
      </button>
    </div>
  );
}

function Stuck({ s, stuck, busy, run }: { s: Styles; stuck: NonNullable<ReturnType<typeof blocker>>; busy: boolean; run: Run }) {
  return (
    <div className="mt-3 px-1">
      <p className={cn('text-sm font-semibold', s.colors.textMain)}>{stuck.title}</p>
      <p className={cn('mt-1 text-sm', s.colors.textMuted)}>{stuck.body}</p>
      {stuck.action && (
        <button type="button" disabled={busy} className="mt-4 min-h-[54px] w-full rounded-2xl text-base font-semibold disabled:opacity-60" style={s.primaryStyle} onClick={() => void run(() => (stuck.action === 'app-settings' ? Toys.openAppSettings() : Toys.setUp()))}>
          {stuck.action === 'app-settings' ? 'Open app settings' : busy ? 'Setting up…' : 'Set up'}
        </button>
      )}
    </div>
  );
}

function UpdateApp({ s, line }: { s: Styles; line: string }) {
  return (
    <div className={cn(s.panel, 'mt-4')}>
      <p className={s.title}>Update the app</p>
      <p className={cn(s.muted, 'mt-1')}>{line} The new one installs over this one, and nothing is lost.</p>
      <a href="/api/app/download" className={cn(s.primary, 'mt-3 inline-flex min-h-11 items-center')} style={s.primaryStyle}>Download it</a>
    </div>
  );
}

/** A finger's level is good for this long, so a page that dies with the finger down goes quiet. */
const HAND_S = 2;
const SEND_MS = 160;
const AGAIN_MS = 700;

/** The owner's finger: levels out at a gentle rate, and the line it drew. */
function useHand(state: ToyState | null, aim: ToyTarget) {
  const [stay, setStay] = useState(false);
  const [drawn, setDrawn] = useState<ToyPhase[] | null>(null);
  const latest = useRef({ stay, seconds: 30, aim });
  latest.current = { stay, seconds: state?.limits.commandSeconds ?? 30, aim };
  const hand = useRef({ level: null as number | null, sent: -1, sentAt: 0, timer: 0, points: [] as Array<[number, number]>, began: 0, liftedAt: 0 });

  const onHand = useMemo(() => {
    const send = (level: number, seconds: number) => { void Toys.vibrate({ level, seconds, ...latest.current.aim }).catch(() => {}); };
    const pump = () => {
      const h = hand.current;
      window.clearTimeout(h.timer);
      if (h.level === null) return;
      const now = performance.now(), since = now - h.sentAt;
      if (h.level !== h.sent ? since >= SEND_MS : h.level > 0 && since >= AGAIN_MS) {
        send(h.level, h.level > 0 ? HAND_S : 0);
        h.sent = h.level;
        h.sentAt = now;
      }
      h.timer = window.setTimeout(pump, SEND_MS / 2);
    };
    return (level: number | null) => {
      const h = hand.current;
      const now = performance.now();
      if (h.level === null && level !== null && now - h.liftedAt > 4_000) { h.points = []; h.began = now; setDrawn(null); }
      const rest = latest.current.stay ? h.level ?? 0 : 0;
      const next = level ?? rest, t = (now - h.began) / 1000;
      const last = h.points[h.points.length - 1];
      if (last && t - last[0] > 0.15) h.points.push([t - 0.05, last[1]]);
      h.points.push([t, next]);
      h.level = level;
      if (level !== null) { pump(); return; }
      window.clearTimeout(h.timer);
      send(rest, rest > 0 ? latest.current.seconds : 0);
      h.sent = -1;
      h.liftedAt = now;
      if (t >= 3 && h.points.some(([, y]) => y > 0)) setDrawn(playFromDrawing(h.points));
    };
  }, []);
  // Control ended, or the page is going: no more from this finger.
  const open = !!state?.control.open;
  useEffect(() => { if (!open) { hand.current.level = null; window.clearTimeout(hand.current.timer); } }, [open]);
  useEffect(() => () => { hand.current.level = null; window.clearTimeout(hand.current.timer); }, []);
  return { onHand, stay, setStay, drawn, setDrawn };
}
