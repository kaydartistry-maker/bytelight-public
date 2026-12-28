// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Moving in: the screens a brand new house opens on. The server keeps the
// place (GET/PUT /api/move-in), so the phone and the laptop agree. Every word
// is in @bytelight/shared (house-words.ts); photos, names and looks go
// through the same doors the companion card, Profiles and Settings use.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { HOUSE_WORDS, fillWords } from '@bytelight/shared';
import { apiFetch, loadProfiles, saveProfiles, useAuth, useProfiles } from '../bytelight';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { tourStart } from '../lib/house-apps';
import { resizeDataUrl } from '../lib/image-resize';
import { useBackHandler } from '../lib/use-back-handler';
import { MOVE_IN_STEPS, MOVE_IN_TOTAL, addTo, dataUrlToBlob, decodeText, emptyBoxes, helloBubbles, isTextFileName, type MoveInStep, type MoveInView, type OpenView } from '../lib/move-in';
import { PhotoCrop } from './PhotoCrop';

interface MoveInProps {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  roster: Array<{ slug: string; display_name: string; avatar_url: string | null; color: string | null; emoji: string | null }>;
  /** True while she is off in Settings or Providers; this waits underneath. */
  away: boolean;
  /** Open the house's own Settings; `done` after Done, `back` after leaving any other way. */
  onPickLook: (done: () => void, back: () => void) => void;
  onOpenProviders: () => void;
  /** A photo or a name changed: the rest of the app should read them again. */
  onPeopleChange: () => void;
  /** `tour` when she wants to be shown around first. */
  onFinished: (threadId: string | null, tour: boolean) => void;
}

const W = HOUSE_WORDS;
const OWNER = 'user';
const NO_NAME = new Set(['', 'you', 'user']);

const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

const joined = (names: string[]) => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export function MoveIn({ themeConfig, themeMode, roster, away, onPickLook, onOpenProviders, onPeopleChange, onFinished }: MoveInProps) {
  const colors = themeConfig[themeMode];
  const profiles = useProfiles();
  const auth = useAuth();
  const canAsk = !auth.checking && (auth.authenticated || !auth.required);
  const [view, setView] = useState<OpenView | null>(null);
  const [notNow, setNotNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Her boxes live here while she types and go to the house a moment later.
  const [mode, setMode] = useState<'each' | 'whole'>('each');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [whole, setWhole] = useState('');
  const [openBox, setOpenBox] = useState<string | null>(null);
  /** She has been told whose box is empty; the next tap goes ahead. */
  const [toldEmpty, setToldEmpty] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boxesLoaded = useRef(false);

  const take = useCallback((next: MoveInView) => {
    // A house that has moved in answers { open: false } and nothing else.
    if (!next.open) { setView(null); return; }
    setView(next);
    if (boxesLoaded.current) return;
    boxesLoaded.current = true;
    setMode(next.mode);
    setDrafts(next.drafts);
    setWhole(next.whole);
    setOpenBox(next.companions[0]?.id ?? null);
  }, []);

  /** Ask the house; null (and a line on screen) when it says no. */
  const ask = useCallback(async (path: string, init?: RequestInit): Promise<void> => {
    try {
      const res = await apiFetch(path, init);
      const body = await res.json().catch(() => null);
      if (body?.open === false) { setView(null); return; }
      if (!res.ok) throw new Error(body?.error ?? String(res.status));
      take(body as MoveInView);
    } catch (err) {
      setError(err instanceof Error && err.message === 'hello_running' ? W.who.helloRunning : W.couldNotSave);
    }
  }, [take]);

  const read = useCallback(async () => {
    try {
      const res = await apiFetch('/api/move-in');
      if (res.ok) take(await res.json() as MoveInView);
    } catch { /* the house is away; the app says so itself */ }
  }, [take]);

  // Once she's through the login gate, and never before.
  useEffect(() => { if (canAsk) void read(); }, [read, canAsk]);
  // The other device may have moved on, or finished.
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible' && view) void read(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [read, view]);

  const showing = !!view && !notNow && !away;
  const step = view?.step ?? 'who';

  const go = useCallback(async (to: MoveInStep) => {
    setError(null);
    setView((v) => (v ? { ...v, step: to } : v));
    await ask('/api/move-in', json('PUT', { step: to }));
  }, [ask]);

  const at = MOVE_IN_STEPS.indexOf(step);
  const back = () => { if (at > 0) void go(step === 'hello' ? 'look' : MOVE_IN_STEPS[at - 1]); };
  useBackHandler(showing && at > 0, back);

  // Step 3 is the house's own Settings.
  useEffect(() => {
    if (!showing || step !== 'look') return;
    onPickLook(() => void go('hello'), () => void go('faces'));
    // Only on arriving at the step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, step]);

  // Step 4: they speak first, without being asked.
  const hello = view?.hello.status ?? 'idle';
  useEffect(() => {
    if (!showing || step !== 'hello') return;
    if (hello === 'idle') { void ask('/api/move-in/hello', { method: 'POST' }); return; }
    if (hello !== 'running') return;
    const t = setInterval(() => void read(), 2000);
    return () => clearInterval(t);
  }, [showing, step, hello, ask, read]);

  if (!view || !showing || step === 'look') return null;

  // ── the boxes ──────────────────────────────────────────────────────────
  const boxes = (next: { mode?: 'each' | 'whole'; drafts?: Record<string, string>; whole?: string }) => {
    const all = { mode, drafts, whole, ...next };
    setMode(all.mode); setDrafts(all.drafts); setWhole(all.whole);
    setToldEmpty(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void apiFetch('/api/move-in', json('PUT', all)).catch(() => { /* saved for real on Move them in */ });
    }, 800);
  };

  const addFiles = async (list: FileList | null, existing: string, set: (text: string) => void) => {
    let text = existing;
    setError(null);
    for (const file of Array.from(list ?? [])) {
      const words = isTextFileName(file.name) ? decodeText(new Uint8Array(await file.arrayBuffer())) : null;
      if (words === null) { setError(fillWords(W.who.badFile, { file: file.name })); continue; }
      text = addTo(text, words);
    }
    if (text !== existing) set(text);
  };

  const saveBoxes = async (body: Record<string, unknown>) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setBusy(true); setError(null);
    await ask('/api/move-in/instructions', json('POST', body));
    setBusy(false);
  };

  const finish = async (tour: boolean) => {
    setBusy(true);
    const threadId = view.hello.threadId;
    try {
      const res = await apiFetch('/api/move-in/finish', { method: 'POST' });
      if (!res.ok && res.status !== 409) throw new Error(String(res.status));
      setView(null);
      // Either way it is offered: Later leaves it waiting on Home.
      await tourStart();
      onFinished(threadId, tour);
    } catch {
      setError(W.couldNotSave);
    } finally {
      setBusy(false);
    }
  };

  // ── shared pieces ──────────────────────────────────────────────────────
  const card = cn('bytelight-theme-panel rounded-[20px] border', colors.panelBorder);
  const field = cn('bytelight-field w-full rounded-[14px] border bg-transparent px-3.5 text-base focus:outline-none', colors.panelBorder, colors.textMain);
  const quiet = cn('min-h-11 rounded-[14px] border px-4 text-[15px] font-medium', colors.panelBorder, colors.textMain);
  const main = (label: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[18px] px-4 text-[17px] font-semibold disabled:opacity-50"
      style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}
    >
      {busy && <Loader2 size={18} className="animate-spin" aria-hidden />}
      {busy ? W.saving : label}
    </button>
  );
  const second = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy} className="min-h-11 w-full px-4 text-[15px] disabled:opacity-50" style={{ color: colors.accent }}>
      {label}
    </button>
  );
  const filePicker = (label: string, existing: string, set: (text: string) => void) => (
    <label className={cn(quiet, 'flex cursor-pointer items-center justify-center focus-within:ring-2')}>
      {label}
      <input
        type="file"
        multiple
        accept=".md,.markdown,.txt,text/plain,text/markdown"
        className="sr-only"
        onChange={(e) => { const input = e.target; void addFiles(input.files, existing, set).then(() => { input.value = ''; }); }}
      />
    </label>
  );

  const names = view.companions.map((c) => c.name);
  const solo = names.length === 1;

  const whoScreen = () => {
    const empty = mode === 'whole' ? [] : emptyBoxes(view.companions, drafts);
    const moveIn = () => {
      if (empty.length && !toldEmpty) { setToldEmpty(true); setOpenBox(empty[0].id); return; }
      setToldEmpty(false);
      void saveBoxes({ mode, drafts, whole });
    };
    const ready = mode === 'whole' ? whole.trim() : Object.values(drafts).some((t) => t.trim());
    return (
      <>
        <Heading title={W.who.title} lead={W.who.lead} muted={colors.textMuted} />
        {mode === 'whole' ? (
          <div className={cn(card, 'flex flex-col gap-3 p-4')} style={{ borderColor: colors.accent }}>
            <label htmlFor="move-in-whole" className="text-lg font-semibold">{fillWords(W.who.wholeLabel, { names: joined(names) })}</label>
            <textarea id="move-in-whole" value={whole} placeholder={W.who.pasteWhole} onChange={(e) => boxes({ whole: e.target.value })} className={cn(field, 'h-44 resize-none py-3 leading-normal')} />
            {filePicker(whole ? W.who.addMore : W.who.addFiles, whole, (text) => boxes({ whole: text }))}
          </div>
        ) : view.companions.map((c) => {
          const text = drafts[c.id] ?? '';
          const set = (t: string) => boxes({ drafts: { ...drafts, [c.id]: t } });
          if (openBox !== c.id) {
            return (
              <div key={c.id} className={cn(card, 'flex items-center justify-between gap-3 px-4 py-3.5')}>
                <span className="min-w-0 truncate text-lg font-semibold">{c.name}</span>
                <button type="button" className={cn(quiet, 'shrink-0')} aria-label={`${c.name}: ${text ? W.who.filled : W.who.open}`} onClick={() => setOpenBox(c.id)}>{text ? W.who.filled : W.who.open}</button>
              </div>
            );
          }
          return (
            <div key={c.id} className={cn(card, 'flex flex-col gap-3 p-4')} style={{ borderColor: colors.accent }}>
              <label htmlFor={`move-in-${c.id}`} className="text-lg font-semibold">{c.name}</label>
              <textarea id={`move-in-${c.id}`} value={text} placeholder={fillWords(W.who.pasteHere, { name: c.name })} onChange={(e) => set(e.target.value)} className={cn(field, 'h-[132px] resize-none py-3 leading-normal')} />
              {filePicker(text ? W.who.addMore : W.who.addFiles, text, set)}
            </div>
          );
        })}
        {!solo && second(mode === 'whole' ? W.who.oneEach : W.who.oneFile, () => boxes({ mode: mode === 'whole' ? 'each' : 'whole' }))}
        <p className={cn('text-sm leading-normal', colors.textMuted)}>{W.who.note}</p>
        {view.ownWords && <p className={cn('text-sm leading-normal', colors.textMuted)}>{W.who.ownWords}</p>}
        <Foot error={error}>
          {toldEmpty && empty.length > 0 && (
            <p role="alert" className="pb-1 text-[15px] font-semibold leading-normal">
              {empty.length === 1 ? fillWords(W.who.emptyOne, { name: empty[0].name }) : fillWords(W.who.emptyMore, { names: joined(empty.map((c) => c.name)) })}
            </p>
          )}
          {main(toldEmpty && empty.length > 0 ? W.who.nextAnyway : W.who.next, moveIn, !ready)}
          {second(view.ownWords ? W.who.keep : W.who.starter, () => void saveBoxes({ keep: true }))}
        </Foot>
      </>
    );
  };

  const helloScreen = () => {
    const status = view.hello.status;
    if (status === 'failed') {
      const t = W.trouble[view.hello.trouble ?? 'other'] ?? W.trouble.other;
      return (
        <>
          <Heading title={solo ? fillWords(W.hello.failedTitleOne, { name: names[0] }) : W.hello.failedTitle} lead={t.why} muted={colors.textMuted} />
          {t.steps.length > 0 && (
            <div className={cn(card, 'flex flex-col gap-3 p-4')}>
              <p className="text-[15px] leading-normal">{W.hello.onTheComputer}</p>
              {t.steps.map((line) => <code key={line} className={cn('select-text break-all rounded-[14px] border px-3.5 py-3 text-sm', colors.panelBorder)}>{line}</code>)}
            </div>
          )}
          {t.steps.length === 0 && view.hello.detail && <p className={cn('select-text break-words text-sm leading-normal', colors.textMuted)}>{view.hello.detail}</p>}
          {t.providers && <button type="button" className={quiet} onClick={onOpenProviders}>{W.hello.openProviders}</button>}
          <Foot error={error}>
            {main(W.hello.retry, () => { setBusy(true); setError(null); void ask('/api/move-in/hello', { method: 'POST' }).finally(() => setBusy(false)); })}
            {second(W.hello.notNow, () => setNotNow(true))}
          </Foot>
        </>
      );
    }
    if (status !== 'done') {
      return (
        <>
          <Heading title={W.hello.waitingTitle} lead={W.hello.waiting} muted={colors.textMuted} />
          <div className="flex flex-1 items-center justify-center" role="status"><Loader2 size={28} className="animate-spin" style={{ color: colors.accent }} aria-label={W.hello.waitingTitle} /></div>
          {error && <Foot error={error}>{main(W.hello.retry, () => { setError(null); void ask('/api/move-in/hello', { method: 'POST' }); })}{second(W.hello.notNow, () => setNotNow(true))}</Foot>}
        </>
      );
    }
    return (
      <>
        <Heading title={solo ? fillWords(W.hello.titleOne, { name: names[0] }) : W.hello.title} muted={colors.textMuted} />
        <div className="flex flex-col gap-4 pt-2">
          {helloBubbles(view.hello.messages, roster).map((b, i) => {
            const face = roster.find((c) => c.slug === b.speaker);
            return (
              <div key={i} className="flex items-start gap-3">
                {face ? <Face face={face} size={46} accent={colors.accent} /> : <div className="w-[46px] shrink-0" />}
                <div className="flex min-w-0 flex-col gap-1.5">
                  {face && <span className="text-sm font-semibold" style={{ color: face.color ?? colors.accent }}>{face.display_name}</span>}
                  <div data-appearance-bubble className={cn('min-w-0 rounded-[20px] rounded-tl-md border px-4 py-3 text-[17px] leading-normal [overflow-wrap:anywhere] [&_p+p]:mt-2', colors.panelBorder)} style={{ background: 'var(--bytelight-comp-bubble)', color: 'var(--bytelight-comp-bubble-text)' }}>
                    <ReactMarkdown>{b.text}</ReactMarkdown>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <Foot error={error}>
          <div className={cn(card, 'flex flex-col gap-3.5 p-5')}>
              <h2 className="text-[21px] font-semibold">{W.tour.title}</h2>
              <p className={cn('text-[15px] leading-normal', colors.textMuted)}>{W.tour.lead}</p>
              {main(W.tour.yes, () => void finish(true))}
              {second(W.tour.later, () => void finish(false))}
            </div>
          
        </Foot>
      </>
    );
  };

  const barAt = step === 'hello' && hello === 'done' ? MOVE_IN_TOTAL : at + 1;
  return (
    <div data-move-in={step} className={cn('absolute inset-0 z-[45] overflow-y-auto overflow-x-hidden', colors.textMain)} style={{ background: 'var(--bytelight-page)' }}>
      <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col gap-[18px] px-[22px]" style={{ paddingTop: 'calc(var(--sat, 0px) + 20px)', paddingBottom: 'calc(var(--sab, 0px) + 20px)' }}>
        <div className="flex items-center gap-2">
          {at > 0 && !(step === 'hello' && hello === 'running') && (
            <button type="button" onClick={back} aria-label={W.back} className={cn('-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full', colors.textMuted)}><ChevronLeft size={22} /></button>
          )}
          <div className="flex flex-1 gap-1.5" role="img" aria-label={fillWords(W.stepLabel, { n: barAt, total: MOVE_IN_TOTAL })}>
            {Array.from({ length: MOVE_IN_TOTAL }, (_, i) => (
              <div key={i} className="h-1 flex-1 rounded-sm" style={{ background: i < barAt ? colors.accent : 'var(--bytelight-hairline)' }} />
            ))}
          </div>
        </div>
        {step === 'who' && whoScreen()}
        {step === 'faces' && (
          <Faces
            companions={view.companions}
            roster={roster}
            owner={{ name: profiles?.[OWNER]?.name ?? '', image: profiles?.[OWNER]?.image ?? null }}
            card={card}
            field={field}
            quiet={quiet}
            muted={colors.textMuted}
            accent={colors.accent}
            onPeopleChange={onPeopleChange}
            foot={(saveName, faceError) => (
              <Foot error={error ?? faceError}>
                {main(W.faces.next, () => { setBusy(true); void saveName().then((ok) => (ok ? go('look') : undefined)).finally(() => setBusy(false)); })}
                {second(W.faces.skip, () => { setBusy(true); void saveName().then((ok) => (ok ? go('look') : undefined)).finally(() => setBusy(false)); })}
              </Foot>
            )}
          />
        )}
        {step === 'hello' && helloScreen()}
      </div>
    </div>
  );
}

function Heading({ title, lead, muted }: { title: string; lead?: string; muted: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-tight [overflow-wrap:anywhere]">{title}</h1>
      {lead && <p className={cn('text-base leading-normal', muted)}>{lead}</p>}
    </div>
  );
}

function Foot({ error, children }: { error: string | null; children: React.ReactNode }) {
  return (
    <div className="mt-auto flex flex-col gap-1.5 pt-2">
      {error && <p role="alert" className="pb-1 text-sm leading-normal text-red-400">{error}</p>}
      {children}
    </div>
  );
}

function Face({ face, size, accent }: { face: { display_name: string; avatar_url: string | null; color: string | null }; size: number; accent: string }) {
  return (
    <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 text-lg font-bold" style={{ width: size, height: size, borderColor: face.color ?? accent }} aria-hidden>
      {face.avatar_url ? <img src={face.avatar_url} alt="" className="h-full w-full object-cover" /> : [...face.display_name][0]?.toUpperCase()}
    </div>
  );
}

// ── Faces ──────────────────────────────────────────────────────────────────

interface FacesProps {
  companions: Array<{ id: string; name: string }>;
  roster: MoveInProps['roster'];
  owner: { name: string; image: string | null };
  card: string; field: string; quiet: string; muted: string; accent: string;
  onPeopleChange: () => void;
  foot: (saveName: () => Promise<boolean>, error: string | null) => React.ReactNode;
}

type Selfie = { picture: string; state: 'ask' | 'saving' | 'saved' | 'no' | 'failed' };

async function uploadPicture(path: string, dataUrl: string): Promise<{ url?: string }> {
  const blob = dataUrlToBlob(dataUrl);
  const form = new FormData();
  form.append('file', blob, `photo.${blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`);
  const res = await apiFetch(path, { method: 'POST', body: form });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function Faces({ companions, roster, owner, card, field, quiet, muted, accent, onPeopleChange, foot }: FacesProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<string>(OWNER);
  const [cropping, setCropping] = useState<{ src: string; who: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [selfies, setSelfies] = useState<Record<string, Selfie>>({});
  const [error, setError] = useState<string | null>(null);
  // Her name shows once Profiles has loaded; setup's stand-ins read as empty.
  const [typed, setTyped] = useState<string | null>(null);
  const known = NO_NAME.has(owner.name.trim().toLowerCase()) ? '' : owner.name;
  const name = typed ?? known;

  const pick = (who: string) => { target.current = who; fileInput.current?.click(); };

  const picked = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { setError(W.faces.photoFailed); return; }
    const reader = new FileReader();
    reader.onload = () => setCropping({ src: String(reader.result), who: target.current });
    reader.onerror = () => setError(W.faces.photoFailed);
    reader.readAsDataURL(file);
  };

  const keep = async (who: string, picture: string, large: string) => {
    setCropping(null); setSaving(who); setError(null);
    try {
      if (who === OWNER) {
        const { url } = await uploadPicture('/api/files', picture);
        const all = await loadProfiles();
        if (!url || !all?.[OWNER] || !(await saveProfiles({ [OWNER]: { ...all[OWNER], image: url } }))) throw new Error('profile');
      } else {
        const res = await apiFetch(`/api/companions/${encodeURIComponent(who)}`, json('PATCH', { avatar_url: picture }));
        if (!res.ok) throw new Error(String(res.status));
        await loadProfiles();
        setSelfies((all) => ({ ...all, [who]: { picture: large, state: 'ask' } }));
      }
      onPeopleChange();
    } catch {
      setError(W.faces.photoFailed);
    } finally {
      setSaving(null);
    }
  };

  const answer = async (who: string, yes: boolean) => {
    const mark = (state: Selfie['state']) => setSelfies((all) => ({ ...all, [who]: { ...all[who], state } }));
    if (!yes) { mark('no'); return; }
    mark('saving');
    try {
      await uploadPicture(`/api/studio/refs/${encodeURIComponent(who)}`, selfies[who].picture);
      mark('saved');
    } catch {
      mark('failed');
    }
  };

  const saveName = async (): Promise<boolean> => {
    const next = name.trim();
    if (!next || next === known) return true;
    setError(null);
    try {
      const res = await apiFetch('/api/preferences', json('PUT', { identity: { user_name: next } }));
      if (!res.ok) throw new Error(String(res.status));
      const all = await loadProfiles();
      if (all?.[OWNER] && !(await saveProfiles({ [OWNER]: { ...all[OWNER], name: next } }))) throw new Error('profile');
      onPeopleChange();
      return true;
    } catch {
      setError(W.couldNotSave);
      return false;
    }
  };

  const circle = (who: string, label: string, image: string | null, size: number, color: string, text: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={saving !== null}
      onClick={() => pick(who)}
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 text-[15px]"
      style={{ width: size, height: size, borderColor: color, background: 'var(--bytelight-surface)' }}
    >
      {saving === who ? <Loader2 size={22} className="animate-spin" />
        : image ? <img src={image} alt="" className="h-full w-full object-cover" />
          : <span className="flex flex-col items-center gap-1.5"><Camera size={20} aria-hidden />{text}</span>}
    </button>
  );

  return (
    <>
      <Heading title={W.faces.title} lead={W.faces.lead} muted={muted} />
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => { picked(e.target.files?.[0]); e.target.value = ''; }} />
      <div className={cn('grid gap-4', companions.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
        {companions.map((c) => {
          const row = roster.find((r) => r.slug === c.id);
          return (
            <div key={c.id} className="flex min-w-0 flex-col items-center gap-3">
              {circle(c.id, fillWords(W.faces.addFor, { name: c.name }), row?.avatar_url ?? null, companions.length > 4 ? 112 : 150, row?.color ?? accent, W.faces.add)}
              <span className="max-w-full truncate text-lg font-semibold">{c.name}</span>
            </div>
          );
        })}
      </div>
      {companions.filter((c) => selfies[c.id] && selfies[c.id].state !== 'no').map((c) => {
        const { state } = selfies[c.id];
        return (
          <div key={c.id} className={cn(card, 'flex flex-col gap-3 p-4')} role="group" aria-label={fillWords(W.faces.selfies, { name: c.name })}>
            {state === 'ask' || state === 'saving' ? (
              <>
                <p className="text-[17px] font-semibold">{fillWords(W.faces.selfies, { name: c.name })}</p>
                <p className={cn('text-sm leading-normal', muted)}>{W.faces.selfiesMore}</p>
                <div className="flex gap-2">
                  <button type="button" disabled={state === 'saving'} onClick={() => void answer(c.id, true)} className="min-h-11 flex-1 rounded-[14px] px-4 text-[15px] font-semibold disabled:opacity-60" style={{ background: accent, color: 'var(--bytelight-on-accent)' }}>{state === 'saving' ? W.saving : W.faces.selfiesYes}</button>
                  <button type="button" disabled={state === 'saving'} onClick={() => void answer(c.id, false)} className={cn(quiet, 'flex-1')}>{W.faces.selfiesNo}</button>
                </div>
              </>
            ) : (
              <p role="status" className="text-[15px] leading-normal">{state === 'saved' ? fillWords(W.faces.selfiesSaved, { name: c.name }) : W.faces.selfiesFailed}</p>
            )}
          </div>
        );
      })}
      <div className={cn(card, 'flex items-center gap-[18px] p-[18px]')}>
        {circle(OWNER, W.faces.yourPhoto, owner.image, 92, accent, W.faces.you)}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor="move-in-me" className={cn('text-sm', muted)}>{W.faces.yourName}</label>
          <input id="move-in-me" type="text" autoComplete="given-name" maxLength={80} value={name} onChange={(e) => setTyped(e.target.value)} className={cn(field, 'min-h-11')} />
        </div>
      </div>
      <p className={cn('text-sm leading-normal', muted)}>{W.faces.note}</p>
      {foot(saveName, error)}
      {cropping && (
        <PhotoCrop
          src={cropping.src}
          onCancel={() => setCropping(null)}
          onFull={() => { const { src, who } = cropping; void resizeDataUrl(src, 1024).then((p) => keep(who, p, p)).catch(() => { setCropping(null); setError(W.faces.photoFailed); }); }}
          onApply={(cropped, large) => void keep(cropping.who, cropped, large)}
        />
      )}
    </>
  );
}
