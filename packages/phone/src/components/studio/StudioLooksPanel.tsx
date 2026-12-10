// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Studio's Looks tab: the one shelf of looks, for the whole Studio. Make,
// edit, duplicate, star and set the default here; Create, the Spellbook and
// the pictures made in chat all use the same list. Same editor the Spellbook
// opens, so there's one way to make a look wherever she starts.
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '../../bytelight';
import type { ThemeMode } from '../../types';
import type { ThemeColors } from '../../lib/theme';
import { ACCENT_TEXT_COLOR_BY_THEME } from './constants';
import { SpellbookLooks } from './spellbook/SpellbookLooks';
import type { Look } from './spellbook/shared';

export function StudioLooksPanel({ colors, themeMode, topSlot, startWith, onBack }: {
  colors: ThemeColors;
  themeMode: ThemeMode;
  /** The Studio's section tabs, shown above the shelf. */
  topSlot: ReactNode;
  /** 'new' opens straight into a new look. */
  startWith?: string | null;
  onBack: () => void;
}) {
  const [looks, setLooks] = useState<Look[] | null>(null);
  const [note, setNote] = useState('');
  const accentStyle = { backgroundColor: colors.accent, color: ACCENT_TEXT_COLOR_BY_THEME[themeMode] };

  useEffect(() => {
    let alive = true;
    apiFetch('/api/studio/spellbook/looks')
      .then((r) => (r.ok ? r.json() : { looks: [] }))
      .then((d: { looks?: Look[] }) => { if (alive) setLooks(d.looks ?? []); })
      .catch(() => { if (alive) setLooks([]); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 2600);
    return () => clearTimeout(t);
  }, [note]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="px-4 pt-4">{topSlot}</div>
      {looks === null ? null : (
        <SpellbookLooks
          colors={colors}
          accentStyle={accentStyle}
          looks={looks}
          startWith={startWith}
          onBack={onBack}
          backLabel="Back to Create"
          onChanged={setLooks}
          onNote={setNote}
        />
      )}
      {note && (
        <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center">
          <span className="rounded-full px-4 py-2 text-sm font-medium shadow-lg" style={accentStyle}>{note}</span>
        </div>
      )}
    </div>
  );
}
