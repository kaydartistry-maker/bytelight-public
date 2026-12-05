// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Friends and rivals: how a familiar stands with everyone else in the house,
// and a way to invite someone over. Their visits to each other show up in the
// diary on their own; this is just the view from one room.
import { useState, type CSSProperties } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../bytelight';

const GOLD = '#d9b46c';
const SERIF: CSSProperties = { fontFamily: '"Cormorant Garamond", "Playfair Display", Georgia, serif' };

export type Bond = { otherId: string; name: string; portraitUrl: string | null; affinity: number; label: string; note: string | null };

/** The bond's colour: warm gold for friends, cool for housemates, red for rivals. */
const tone = (a: number) => (a >= 0.25 ? GOLD : a > -0.25 ? 'rgba(255,255,255,0.55)' : '#ff6b62');

export function Bonds({ familiarId, bonds, name, onVisited }: { familiarId: string; bonds: Bond[]; name: string; onVisited: (line: string, bonds: Bond[]) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [line, setLine] = useState('');
  if (bonds.length === 0) return null;
  const invite = async (other: string) => {
    setBusy(other);
    try {
      const response = await apiFetch(`/api/familiars/${encodeURIComponent(familiarId)}/invite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ other }) });
      const json = await response.json().catch(() => ({}));
      if (response.ok) { setLine(json.line); onVisited(json.line, json.bonds); }
    } finally { setBusy(null); }
  };
  return <section className="space-y-2">
    <h3 className="text-[11px] font-semibold uppercase tracking-widest text-white/60">Friends &amp; rivals</h3>
    {line && <p className="text-sm italic text-white/85" style={SERIF}>{line}</p>}
    <ul className="space-y-2">{bonds.map((b) => <li key={b.otherId} className="flex items-center gap-3 rounded-xl bg-black/25 px-3 py-2">
      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border" style={{ borderColor: tone(b.affinity) }}>
        {b.portraitUrl ? <img src={b.portraitUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center bg-white/10 text-sm" style={SERIF}>{b.name.charAt(0)}</div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm" style={SERIF}>{b.name}</div>
        <div className="truncate text-[11px]" style={{ color: tone(b.affinity) }}>{b.label}{b.note ? <span className="text-white/45"> · {b.note}</span> : null}</div>
      </div>
      <button type="button" disabled={busy !== null} onClick={() => void invite(b.otherId)} className="shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold text-white/80 disabled:opacity-50"
        style={{ borderColor: `color-mix(in srgb, ${GOLD} 40%, transparent)` }}>{busy === b.otherId ? <Loader2 size={12} className="animate-spin" /> : 'Invite over'}</button>
    </li>)}</ul>
    <p className="text-[11px] text-white/45">They drop in on each other on their own, too. {name} is never alone for long.</p>
  </section>;
}
