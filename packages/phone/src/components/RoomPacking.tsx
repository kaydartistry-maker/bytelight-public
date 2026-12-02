// Packing for this room.
//
// Opens under a thread's ⋮ menu. Each thing the house sends along with every
// message can be packed for this room or left home: a Discord room has no use
// for the owner's cycle or the house sticker packs. Anything left alone follows the
// house, and the parts that hold a room together (who we are, the time, the
// room's rules, the tools it needs to talk) are never listed, so they can't
// be switched off by accident. The backend is services/room-packing.ts.

import React, { useEffect, useState } from 'react';
import { apiFetch } from '../bytelight';
import type { ThemeColors } from '../lib/theme';
import { cn } from '../lib/utils';

interface PackedHook {
  label: string;
  name: string;
  note: string;
  packing: boolean;
}

export function RoomPacking({ threadId, colors }: { threadId: string; colors: ThemeColors }) {
  const [hooks, setHooks] = useState<PackedHook[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setHooks(null);
    setError(null);
    apiFetch(`/api/threads/${threadId}/packing`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The packing list did not load.');
        return res.json() as Promise<{ hooks: PackedHook[] }>;
      })
      .then((data) => { if (live) setHooks(data.hooks); })
      .catch((err: unknown) => { if (live) setError(err instanceof Error ? err.message : 'The packing list did not load.'); });
    return () => { live = false; };
  }, [threadId]);

  async function set(label: string, packing: boolean) {
    setBusy(label);
    setError(null);
    try {
      const res = await apiFetch(`/api/threads/${threadId}/packing/hooks/${encodeURIComponent(label)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packing }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That did not save.');
      setHooks(data.hooks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  const leftHome = hooks?.filter((h) => !h.packing).length ?? 0;

  return (
    <div className="px-2.5 pb-2 pt-1">
      <p className={cn('text-[11px] leading-snug', colors.textMuted)}>
        Just this room. Anything left alone follows the house, and a change holds from the next message.
        Who we are, the time and the room's own rules always come.
      </p>
      {hooks && (
        <p className={cn('mt-1 text-[11px] font-medium', colors.textMain)}>
          {leftHome === 0 ? 'Packing everything the house sends.' : `${leftHome} ${leftHome === 1 ? 'thing' : 'things'} staying home.`}
        </p>
      )}
      {error && <p className="mt-1.5 text-[11px]" style={{ color: colors.accent }}>{error}</p>}
      {!hooks && !error && <p className={cn('mt-2 text-[11px]', colors.textMuted)}>Opening the suitcase…</p>}
      <div className="mt-2 flex flex-col gap-2">
        {hooks?.map((h) => (
          <div key={h.label}>
            <div className="flex items-baseline justify-between gap-2">
              <span className={cn('text-xs', colors.textMain)}>{h.name}</span>
            </div>
            <div className={cn('text-[10px] leading-snug', colors.textMuted)}>{h.note}</div>
            <div className="mt-1 flex gap-1.5">
              {([
                { packing: true, text: 'Packing' },
                { packing: false, text: 'Staying home' },
              ]).map((opt) => {
                const active = h.packing === opt.packing;
                return (
                  <button
                    key={opt.text}
                    onClick={(e) => { e.stopPropagation(); if (!active) void set(h.label, opt.packing); }}
                    disabled={busy === h.label}
                    aria-pressed={active}
                    className={cn('rounded-full border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50', colors.panelBorder, active ? '' : colors.textMain)}
                    style={active ? { background: colors.accent, color: 'var(--bytelight-on-accent)', borderColor: colors.accent } : undefined}
                  >
                    {opt.text}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
