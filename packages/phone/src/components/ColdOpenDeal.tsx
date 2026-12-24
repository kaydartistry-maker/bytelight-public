// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Cold Open: improv on the Story Shelf. Four cards from the house deck (where,
// who, the twist, three words); lock the ones you like, redeal the rest, and
// the curtain goes up with no script. Curtain up shelves it as a book whose
// first page is the stage directions, so the first line is hers.
import { useState } from 'react';
import { Lock, LockOpen, RefreshCw, Sparkles, Theater, X } from 'lucide-react';
import {
  COLD_OPEN_LABELS,
  asSentence,
  castLine,
  dealHand,
  type ColdOpenCard,
  type ColdOpenHand,
} from '@bytelight/shared';
import type { ThemeColors } from '../lib/theme';
import { cn } from '../lib/utils';
import { apiFetch } from '../bytelight';

const CARDS: ColdOpenCard[] = ['where', 'who', 'twist', 'words'];
const CARD_BG = 'color-mix(in oklch, var(--bytelight-text) 5%, transparent)';
const HAIRLINE = 'color-mix(in oklch, var(--bytelight-border) 80%, transparent)';
const ACCENT_FILL = { background: 'var(--bytelight-selected-fill)', color: 'var(--bytelight-on-accent)' } as const;

export function ColdOpenDeal({
  colors,
  names,
  onClose,
  onCurtain,
}: {
  colors: ThemeColors;
  /** The two on stage, lead first, for reading the cast card. */
  names: [string, string];
  onClose: () => void;
  /** The book is on the shelf: open it. */
  onCurtain: (bookId: string) => void;
}) {
  const [hand, setHand] = useState<ColdOpenHand>(() => dealHand(null));
  const [kept, setKept] = useState<Set<ColdOpenCard>>(() => new Set());
  const [raising, setRaising] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  const toggle = (card: ColdOpenCard) => setKept((prev) => {
    const next = new Set(prev);
    if (next.has(card)) next.delete(card); else next.add(card);
    return next;
  });
  /** Redeal one card, or every card not locked. */
  const redeal = (only?: ColdOpenCard) => {
    const keep = new Set<ColdOpenCard>(only ? CARDS.filter((c) => c !== only) : kept);
    setHand((h) => dealHand(h, keep));
  };

  const text = (card: ColdOpenCard) => {
    if (card === 'words') return hand.words.join(' · ');
    if (card === 'who') return asSentence(castLine(hand.who, names[0], names[1]));
    return asSentence(hand[card]);
  };

  const curtain = async () => {
    setRaising(true);
    setTrouble(null);
    try {
      const res = await apiFetch('/api/story-shelf/cold-open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hand }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.book?.id) throw new Error(body?.error || 'The curtain stuck. Try again.');
      onCurtain(body.book.id);
    } catch (err) {
      setTrouble(err instanceof Error ? err.message : 'The curtain stuck. Try again.');
      setRaising(false);
    }
  };

  return (
    <section className={cn('mb-5 rounded-2xl border p-4', colors.panelBg)} style={{ borderColor: HAIRLINE }}>
      <div className="flex items-start gap-2">
        <Theater size={20} className="mt-0.5 flex-shrink-0" style={{ color: 'var(--bytelight-accent)' }} />
        <div className="min-w-0 flex-1">
          <div className={cn('text-[17px] font-bold leading-tight', colors.textMain)}>Cold Open</div>
          <div className={cn('text-[12px]', colors.textMuted)}>No script. Lock what you like, redeal the rest.</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Put the cards away" className={cn('rounded-full p-1.5 hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}>
          <X size={16} />
        </button>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        {CARDS.map((card) => {
          const locked = kept.has(card);
          return (
            <div
              key={card}
              className="rounded-xl border px-3 py-2.5"
              style={{ borderColor: locked ? 'var(--bytelight-accent)' : HAIRLINE, background: CARD_BG }}
            >
              <div className="flex items-center gap-2">
                <span className={cn('flex-1 text-[10px] font-bold uppercase tracking-[0.14em]', colors.textMuted)}>{COLD_OPEN_LABELS[card]}</span>
                {!locked && (
                  <button type="button" onClick={() => redeal(card)} aria-label={`Redeal ${COLD_OPEN_LABELS[card]}`} className={cn('rounded-full p-1 hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}>
                    <RefreshCw size={13} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggle(card)}
                  aria-pressed={locked}
                  className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', locked ? '' : colors.textMuted)}
                  style={locked ? ACCENT_FILL : { border: `1px solid ${HAIRLINE}` }}
                >
                  {locked ? <Lock size={11} /> : <LockOpen size={11} />} {locked ? 'Kept' : 'Keep'}
                </button>
              </div>
              <p className={cn('mt-1 text-[15px] leading-snug [overflow-wrap:anywhere]', colors.textMain)}>{text(card)}</p>
            </div>
          );
        })}
      </div>

      {trouble && <p className="mt-2 text-[12px]" style={{ color: 'var(--bytelight-accent)' }}>{trouble}</p>}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => redeal()}
          disabled={raising || kept.size === CARDS.length}
          aria-label="Redeal every card not kept"
          className={cn('flex items-center justify-center rounded-xl border px-3.5 disabled:opacity-40', colors.textMain)}
          style={{ borderColor: HAIRLINE }}
        >
          <RefreshCw size={17} />
        </button>
        <button
          type="button"
          onClick={() => void curtain()}
          disabled={raising}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-bold disabled:opacity-60"
          style={ACCENT_FILL}
        >
          <Sparkles size={17} /> {raising ? 'Lights…' : 'Curtain up'}
        </button>
      </div>
    </section>
  );
}
