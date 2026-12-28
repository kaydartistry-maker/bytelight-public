// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The house tour: one stop at a time, drawn over the app. Words and order
// come from @bytelight/shared (house-tour.ts, house-words.ts); her place is
// kept on the house. A key pasted here goes to the same Secrets the
// Integrations screen uses, and nowhere else.
import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { HOUSE_WORDS, PHONE_GUIDE, fillWords, isAppStop, stopAt, TOUR_STOPS, type TourStop, type TourTarget } from '@bytelight/shared';
import { apiFetch } from '../bytelight';
import { APPS } from '../lib/apps';
import { setHouseApp, tourGo, tourNext, useHouseApps } from '../lib/house-apps';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { useBackHandler } from '../lib/use-back-handler';

interface TourProps {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  open: boolean;
  /** Straight to the screen a stop is about; the tour waits underneath. */
  onGo: (target: TourTarget) => void;
  onClose: () => void;
}

const W = HOUSE_WORDS.tour;

/** Pictures need a sign-in or a key. Unknown (the house didn't answer) says nothing. */
async function studioReady(): Promise<boolean | null> {
  try {
    const [codex, studio] = await Promise.all([apiFetch('/api/auth/codex/status'), apiFetch('/api/studio/settings')]);
    if (!codex.ok || !studio.ok) return null;
    return (await codex.json()).loggedIn === true || (await studio.json()).settings?.hasOpenaiKey === true;
  } catch {
    return null;
  }
}

async function hasKey(name: string): Promise<boolean> {
  try {
    const res = await apiFetch('/api/secrets');
    if (!res.ok) return false;
    const rows = (await res.json()).secrets as Array<{ name: string; hasValue?: boolean }> | undefined;
    return !!rows?.find((s) => s.name === name)?.hasValue;
  } catch {
    return false;
  }
}

export function Tour({ themeConfig, themeMode, open, onGo, onClose }: TourProps) {
  const colors = themeConfig[themeMode];
  const { tour } = useHouseApps();
  const [hunting, setHunting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [draft, setDraft] = useState('');
  const [noStudio, setNoStudio] = useState(false);

  const stop: TourStop = stopAt(tour?.at);
  const showing = open && tour?.status === 'open';
  const stops = TOUR_STOPS;
  const at = stops.findIndex((s) => s.id === stop.id);
  const back = () => {
    setError(false);
    if (hunting) { setHunting(false); setDraft(''); return; }
    if (at > 0) void tourGo(stops[at - 1].id); else onClose();
  };
  useBackHandler(showing, back);

  // A new stop starts clean; a half-pasted key never follows her to the next.
  useEffect(() => { setHunting(false); setDraft(''); setError(false); }, [stop.id]);
  useEffect(() => {
    if (!showing || stop.id !== 'studio') return;
    let gone = false;
    void studioReady().then((ready) => { if (!gone) setNoStudio(ready === false); });
    return () => { gone = true; };
  }, [showing, stop.id]);

  if (!showing) return null;

  const run = async (step: () => Promise<boolean>) => {
    setBusy(true); setError(false);
    if (!(await step())) setError(true);
    setBusy(false);
  };
  const next = () => tourNext(stop.id);
  const last = at === stops.length - 1;

  const keep = () => run(async () => {
    if (!(await setHouseApp(stop.id, true))) return false;
    if (stop.hunt && !(await hasKey(stop.hunt.secret))) { setHunting(true); return true; }
    return next();
  });
  const drop = () => run(async () => (await setHouseApp(stop.id, false)) && next());
  const saveKey = () => run(async () => {
    try {
      const res = await apiFetch(`/api/secrets/${encodeURIComponent(stop.hunt!.secret)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: draft.trim() }),
      });
      if (!res.ok) return false;
    } catch {
      return false;
    }
    setDraft('');
    return next();
  });
  const go = () => {
    if (stop.go === 'phone-guide') { window.open(PHONE_GUIDE, '_blank', 'noopener,noreferrer'); return; }
    onGo(stop.id === 'studio' && noStudio ? 'studio-settings' : stop.go!);
  };

  const main = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" onClick={onClick} disabled={busy || disabled} className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[18px] px-4 text-[17px] font-semibold disabled:opacity-50" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>
      {busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{label}
    </button>
  );
  const outline = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy} className={cn('min-h-[50px] w-full rounded-[18px] border px-4 text-base font-medium disabled:opacity-50', colors.panelBorder)}>{label}</button>
  );
  const link = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy} className="flex min-h-11 items-center text-[15px]" style={{ color: colors.accent }}>{label}</button>
  );
  const Icon = APPS.find((a) => a.id === stop.id)?.icon;
  const fact = (label: string, value: string) => (
    <div className={cn('flex justify-between gap-4 border-t py-2.5 text-[15px] leading-normal first:border-t-0', colors.panelBorder)}>
      <span className={cn('shrink-0', colors.textMuted)}>{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
  const failed = error && <p role="alert" className="text-center text-sm text-red-400">{HOUSE_WORDS.couldNotSave}</p>;

  return (
    <div data-tour={hunting ? `${stop.id}-key` : stop.id} className={cn('absolute inset-0 z-[45] overflow-y-auto overflow-x-hidden', colors.textMain)} style={{ background: 'var(--bytelight-page)' }}>
      <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col gap-4 px-[22px]" style={{ paddingTop: 'calc(var(--sat, 0px) + 16px)', paddingBottom: 'calc(var(--sab, 0px) + 20px)' }}>
        {hunting && stop.hunt ? (
          <>
            <div className="flex min-h-11 items-center justify-between">
              {link(fillWords(W.backTo, { name: stop.title }), back)}
              <KeyRound size={26} style={{ color: colors.accent }} aria-hidden />
            </div>
            <div className="flex flex-col gap-2">
              <h1 className="text-[32px] font-bold leading-[1.1] tracking-tight">{W.huntTitle}</h1>
              <p className={cn('text-base leading-normal', colors.textMuted)}>{stop.hunt.lead}</p>
            </div>
            <ol className="flex flex-col gap-3.5">
              {stop.hunt.steps.map((s, i) => (
                <li key={s} className="flex items-start gap-3.5 text-base leading-normal">
                  <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border text-[15px] font-semibold" style={{ borderColor: colors.accent, color: colors.accent }}>{i + 1}</span>
                  <span className="pt-0.5">{s}</span>
                </li>
              ))}
            </ol>
            <a href={stop.hunt.link} target="_blank" rel="noopener noreferrer" className="flex min-h-[50px] items-center justify-center rounded-[18px] border px-4 text-base font-medium" style={{ borderColor: colors.accent }}>{stop.hunt.linkLabel}</a>
            <div className={cn('bytelight-theme-panel flex flex-col gap-2.5 rounded-[20px] border p-[18px]', colors.panelBorder)}>
              <label htmlFor="tour-key" className="text-base font-semibold">{W.pasteKey}</label>
              <input id="tour-key" type="password" autoComplete="off" value={draft} placeholder={W.keyPlaceholder} onChange={(e) => setDraft(e.target.value)} className={cn('bytelight-field min-h-[50px] w-full rounded-[14px] border bg-transparent px-3.5 text-base focus:outline-none', colors.panelBorder)} />
              <p className={cn('text-sm leading-normal', colors.textMuted)}>{W.keySafe}</p>
            </div>
            <div className="mt-auto flex flex-col gap-1.5">
              {failed}
              {main(W.saveKey, () => void saveKey(), !draft.trim())}
              <button type="button" onClick={() => void run(next)} disabled={busy} className="min-h-11 text-[15px]" style={{ color: colors.accent }}>{stop.hunt.later}</button>
            </div>
          </>
        ) : (
          <>
            <div className="flex min-h-11 items-center justify-between">
              {at > 0 ? link(HOUSE_WORDS.back, back) : <span className="text-base font-semibold">{W.name}</span>}
              <span className={cn('text-sm', colors.textMuted)}>{fillWords(W.place, { n: at + 1, total: stops.length })}</span>
              {link(W.saveSpot, onClose)}
            </div>
            <div className="bytelight-theme-panel flex flex-1 flex-col gap-4 rounded-[28px] border-[1.5px] px-5 py-6" style={{ borderColor: colors.accent }}>
              {Icon && <Icon size={44} strokeWidth={1.5} style={{ color: colors.accent }} aria-hidden />}
              <div className="flex flex-col gap-2">
                <h1 className="text-[30px] font-bold leading-[1.1] tracking-tight">{stop.title}</h1>
                <p className="text-base leading-normal">{stop.what}</p>
                {stop.id === 'studio' && noStudio && <p role="status" className="text-base font-semibold leading-normal">{W.noStudio}</p>}
              </div>
              <div className="flex flex-col">
                {fact(W.needsKey, stop.key)}
                {fact(W.skipIf, stop.skip)}
              </div>
              <div className="mt-auto flex flex-col gap-2.5">
                {failed}
                {isAppStop(stop) ? (
                  <>{main(W.keep, () => void keep())}{outline(W.drop, () => void drop())}</>
                ) : (
                  <>{main(stop.goLabel ?? '', go)}{outline(last ? W.finish : W.next, () => void run(next))}</>
                )}
              </div>
            </div>
            <p className={cn('text-center text-sm leading-normal', colors.textMuted)}>{W.changeMind}</p>
          </>
        )}
      </div>
    </div>
  );
}
