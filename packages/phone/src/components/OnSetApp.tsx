// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// On Set: improv with your companions, dealt as a call sheet. A room of its own in
// the Library. The sheet comes from the house deck (@bytelight/shared
// cold-open.ts): tap any line to recast it, call Action, and the take is
// rolling with the first line hers. Dailies keeps every take. A take is read
// and played in the Story Shelf's reader, opened on that one take.
import { useCallback, useEffect, useState } from 'react';
import { Clapperboard, Film, Loader2, MapPin, Megaphone, Package, Users } from 'lucide-react';
import {
  COLD_OPEN_GENRE,
  COLD_OPEN_LABELS,
  asSentence,
  castLine,
  dealHand,
  type ColdOpenCard,
  type ColdOpenHand,
  type StoryBookSummary,
} from '@bytelight/shared';
import { AppShell } from './AppShell';
import { StoryShelfApp } from './StoryShelfApp';
import type { ThemeConfig } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../bytelight';
import { useHouseRoster } from '../lib/house';

const ROW_ICON: Record<ColdOpenCard, typeof MapPin> = { where: MapPin, who: Users, twist: Megaphone, words: Package };
const ROWS: ColdOpenCard[] = ['where', 'who', 'twist', 'words'];
const AMBER = '#fcd34d';

export function OnSetApp({ onClose, themeConfig, themeMode, openTakeId }: {
  onClose: () => void;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  /** A take tapped on the Library's plank: open straight onto it. */
  openTakeId?: string | null;
}) {
  const colors = themeConfig[themeMode];
  const { companions } = useHouseRoster();
  // A house of one plays both parts, as the server casts it (cold-open.ts onStage).
  const lead = companions[0]?.display_name ?? 'your companion';
  const names: [string, string] = [lead, companions[1]?.display_name ?? lead];
  const [hand, setHand] = useState<ColdOpenHand>(() => dealHand(null));
  const [take, setTake] = useState(1);
  const [rolling, setRolling] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [takes, setTakes] = useState<StoryBookSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(openTakeId ?? null);

  const loadTakes = useCallback(async () => {
    try {
      const res = await apiFetch('/api/story-shelf');
      const data = res.ok ? await res.json() : null;
      const books: StoryBookSummary[] = Array.isArray(data?.books) ? data.books : [];
      setTakes(books.filter((b) => b.genre === COLD_OPEN_GENRE));
    } catch {
      setTakes([]);
    }
  }, []);
  useEffect(() => { if (!open) void loadTakes(); }, [open, loadTakes]);

  /** Recast one line: a fresh card from the deck, and the take counter ticks. */
  const recast = (card: ColdOpenCard) => {
    setHand((h) => dealHand(h, new Set(ROWS.filter((c) => c !== card))));
    setTake((t) => t + 1);
  };

  const action = async () => {
    setRolling(true);
    setTrouble(null);
    try {
      const res = await apiFetch('/api/story-shelf/cold-open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hand }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.book?.id) throw new Error(body?.error || 'The camera jammed. Try again.');
      setHand(dealHand(null));
      setTake(1);
      setOpen(body.book.id);
    } catch (err) {
      setTrouble(err instanceof Error ? err.message : 'The camera jammed. Try again.');
    } finally {
      setRolling(false);
    }
  };


  if (open) {
    return (
      <StoryShelfApp
        onlyBookId={open}
        title="On Set"
        onClose={() => setOpen(null)}
        themeConfig={themeConfig}
        themeMode={themeMode}
      />
    );
  }

  const line = (card: ColdOpenCard) => {
    if (card === 'who') return asSentence(castLine(hand.who, names[0], names[1]));
    if (card === 'words') return null;
    return asSentence(hand[card]);
  };
  const rollingTakes = (takes ?? []).filter((t) => t.status !== 'finished');
  const dailies = (takes ?? []).filter((t) => t.status === 'finished');

  return (
    <AppShell title="On Set" icon={Clapperboard} onClose={onClose} themeConfig={themeConfig} themeMode={themeMode}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-5">
        {/* The call sheet: a piece of paper from a set, in its own colors whatever the theme. */}
        <section className="overflow-hidden rounded-sm border border-zinc-700 bg-[#151515] text-zinc-100 shadow-2xl">
          <div className="border-b-4 border-double border-zinc-600 bg-zinc-900 px-4 pb-2 pt-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2" style={{ color: AMBER }}>
                <Clapperboard size={20} />
                <span className="font-mono text-[12px] tracking-[0.25em]">CALL SHEET</span>
              </div>
              <span className="font-mono text-[11px] text-zinc-400">SC 1 · TAKE {take}</span>
            </div>
            <div className="mt-1 text-[22px] font-black tracking-tight">On Set</div>
            <div className="font-mono text-[12px] text-zinc-400">Unscripted. Tap any line to recast it.</div>
          </div>
          <div className="px-4">
            {ROWS.map((card) => {
              const Icon = ROW_ICON[card];
              return (
                <button
                  key={card}
                  type="button"
                  onClick={() => recast(card)}
                  className="grid w-full grid-cols-[92px_1fr] gap-3 border-b border-dashed border-zinc-700 py-3 text-left active:bg-white/5"
                >
                  <span className="flex items-start gap-1.5 pt-0.5 font-mono text-[11px] uppercase tracking-wider" style={{ color: AMBER }}>
                    <Icon size={12} className="mt-0.5 flex-shrink-0" />
                    {COLD_OPEN_LABELS[card]}
                  </span>
                  {card === 'words' ? (
                    <span>
                      <span className="flex flex-wrap gap-1.5">
                        {hand.words.map((w) => (
                          <span key={w} className="rounded border px-2 py-0.5 font-mono text-[12px]" style={{ borderColor: 'rgba(252,211,77,0.4)', background: 'rgba(252,211,77,0.1)', color: AMBER }}>
                            {w}
                          </span>
                        ))}
                      </span>
                      <span className="mt-1 block text-[11px] text-zinc-500">Every prop gets used on camera.</span>
                    </span>
                  ) : (
                    <span className="text-[14.5px] leading-snug">{line(card)}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="p-4">
            {trouble && <p className="mb-2 text-center text-[12px] text-rose-300">{trouble}</p>}
            <button
              type="button"
              onClick={() => void action()}
              disabled={rolling}
              className="w-full rounded-md py-3.5 text-[15px] font-black tracking-[0.2em] text-black disabled:opacity-60"
              style={{ background: '#fbbf24' }}
            >
              {rolling ? 'ROLLING…' : 'ACTION'}
            </button>
            <p className="mt-2 text-center font-mono text-[11px] text-zinc-500">Your line first. Call “Cut” to wrap.</p>
          </div>
        </section>

        {takes === null ? (
          <div className={cn('flex items-center justify-center gap-2 py-4 text-xs', colors.textMuted)}><Loader2 size={14} className="animate-spin" /> Pulling the reels…</div>
        ) : (
          <>
            {rollingTakes.length > 0 && <TakeList label="Still rolling" takes={rollingTakes} colors={colors} onOpen={setOpen} />}
            <TakeList label="Dailies" takes={dailies} colors={colors} onOpen={setOpen} empty="No takes in the can yet. Call Action." />
          </>
        )}
      </div>
    </AppShell>
  );
}

function TakeList({ label, takes, colors, onOpen, empty }: {
  label: string;
  takes: StoryBookSummary[];
  colors: ThemeConfig['dark'];
  onOpen: (id: string) => void;
  empty?: string;
}) {
  return (
    <section>
      <div className={cn('mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em]', colors.textMuted)}>
        <Film size={12} /> {label} <span className="opacity-60">{takes.length}</span>
      </div>
      {takes.length === 0 ? (
        <p className={cn('rounded-xl border px-3 py-4 text-center text-[12px]', colors.panelBg, colors.panelBorder, colors.textMuted)}>{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {takes.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onOpen(t.id)}
                className={cn('w-full rounded-xl border px-3 py-2.5 text-left', colors.panelBg, colors.panelBorder)}
              >
                <div className={cn('truncate text-[14px] font-semibold', colors.textMain)}>{t.title.replace(/^On Set: /, '')}</div>
                <div className={cn('mt-0.5 truncate text-[12px]', colors.textMuted)}>
                  {t.blurb ? `${t.blurb} · ` : ''}{new Date(t.createdAt).toLocaleDateString()}
                  {t.awaiting === 'move' ? ' · your line' : t.awaiting === 'scene' ? ' · they\'re playing' : ''}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
