// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Home a new house opens on: who's home, and the rooms she kept. Her
// widgets, once she adds any, sit between them. Older houses keep their own
// Home (HomeScreen.tsx picks).
import React from 'react';
import { HOUSE_WORDS, fillWords, stopAt } from '@bytelight/shared';
import { useBytelight } from '../bytelight';
import type { AppDef } from '../lib/apps';
import { replyLines } from '../lib/home-widgets';
import { splitBySpeaker } from '../lib/speakers';
import { namesLine } from '../lib/residents';
import type { ThemeColors } from '../lib/theme';
import { cn } from '../lib/utils';
import type { WidgetCompanion } from './HomeWidgets';

export interface RoomsHomeProps {
  houseName: string;
  ownerName: string;
  apps: AppDef[];
  /** The stop she left the tour at, or null when there is nothing to finish. */
  tourAt: string | null;
  onTour: () => void;
}

interface Props extends RoomsHomeProps {
  companions: WidgetCompanion[];
  unread: number;
  colors: ThemeColors;
  onOpen: (app: AppDef) => void;
  onOpenMessages: () => void;
  /** Her widgets, when she has any. */
  children?: React.ReactNode;
}

/** The last thing anyone said, and who said it: "Teacup: Kettle's on." */
export function latestLine(content: string, companions: readonly WidgetCompanion[]): string {
  const roster = companions.map((c) => ({ slug: c.slug, display_name: c.name }));
  const said = splitBySpeaker(content, roster);
  const last = said[said.length - 1];
  if (!last) return '';
  const line = replyLines(last.text, 1)[0]?.text ?? '';
  const who = companions.length > 1 ? companions.find((c) => c.slug === last.speaker)?.name : undefined;
  return who && line ? `${who}: ${line}` : line;
}

export function RoomsHome({ houseName, ownerName, apps, tourAt, onTour, companions, unread, colors, onOpen, onOpenMessages, children }: Props) {
  const W = HOUSE_WORDS.home;
  const messages = useBytelight((s) => s.messages);
  let line = '';
  for (let i = messages.length - 1; i >= 0 && !line; i--) {
    const m = messages[i];
    if (m.role === 'companion' && !m.deleted_at) line = latestLine(m.content, companions);
  }
  const card = cn('bytelight-theme-panel border', colors.panelBorder);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col gap-5 pb-6">
      <div className="flex min-w-0 flex-col gap-1">
        {houseName && <span className={cn('truncate text-[15px]', colors.textMuted)}>{houseName}</span>}
        <h1 className="text-[34px] font-bold leading-[1.1] tracking-tight [overflow-wrap:anywhere]">
          {ownerName ? fillWords(W.welcome, { name: ownerName }) : W.welcomeNoName}
        </h1>
      </div>
      {companions.length > 0 && (
        <button type="button" onClick={onOpenMessages} className={cn(card, 'flex w-full items-center gap-3.5 rounded-3xl p-[18px] text-left')}>
          <span className="flex shrink-0" aria-hidden>
            {companions.slice(0, 3).map((c, i) => (
              <span key={c.slug} className="flex h-[50px] w-[50px] items-center justify-center overflow-hidden rounded-full border-2 text-lg font-bold" style={{ marginLeft: i ? -14 : 0, borderColor: c.color ?? colors.accent, background: 'var(--bytelight-page)' }}>
                {c.avatar ? <img src={c.avatar} alt="" className="h-full w-full object-cover" /> : [...c.name][0]?.toUpperCase()}
              </span>
            ))}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[17px] font-semibold">{namesLine(companions.map((c) => c.name))}</span>
            <span className={cn('line-clamp-2 text-[15px] leading-snug', colors.textMuted)}>{line || W.nothingYet}</span>
          </span>
          {unread > 0 && (
            <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }} aria-label={fillWords(W.unread, { n: unread })}>{unread}</span>
          )}
        </button>
      )}
      {tourAt && (
        <div className="bytelight-theme-panel flex items-center justify-between gap-3.5 rounded-[20px] border px-[18px] py-4" style={{ borderColor: colors.accent }}>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-base font-semibold">{HOUSE_WORDS.tour.homeTitle}</span>
            <span className={cn('truncate text-sm', colors.textMuted)}>{fillWords(HOUSE_WORDS.tour.homeNext, { name: stopAt(tourAt).title })}</span>
          </div>
          <button type="button" onClick={onTour} className="min-h-11 shrink-0 rounded-[14px] px-[18px] text-[15px] font-semibold" style={{ background: colors.accent, color: 'var(--bytelight-on-accent)' }}>{HOUSE_WORDS.tour.homeGo}</button>
        </div>
      )}
      {children}
      <h2 className={cn('mt-1.5 text-base font-semibold', colors.textMuted)}>{W.rooms}</h2>
      <div className="grid grid-cols-3 gap-3">
        {apps.map((app) => (
          <button key={app.id} type="button" onClick={() => onOpen(app)} className={cn(card, 'flex min-h-[104px] min-w-0 flex-col items-center justify-center gap-2.5 rounded-[20px] px-1.5 py-3 text-sm font-medium')}>
            <app.icon size={28} strokeWidth={1.7} style={{ color: colors.accent }} aria-hidden />
            <span className="max-w-full text-center leading-tight [overflow-wrap:anywhere]">{app.name}</span>
          </button>
        ))}
      </div>
      <p className={cn('mt-auto pt-2 text-center text-sm leading-normal', colors.textMuted)}>{W.offNote}</p>
    </div>
  );
}
