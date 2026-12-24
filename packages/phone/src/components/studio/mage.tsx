// Mage.space on the phone: the live model list, the owner's Gems, and the picker.
// The house reads Mage (GET /api/studio/mage/catalog); the key never comes
// to the phone.
import { useEffect, useState, type CSSProperties } from 'react';
import { apiFetch } from '../../bytelight';
import { cn } from '../../lib/utils';

export interface MageModel {
  key: string;
  architecture: string;
  modelId: string;
  name: string;
  gems: number | null;
  maxRefs: number;
  label: string;
  pack: boolean;
}

export interface MageCatalog {
  models: MageModel[];
  balance: number | null;
  signedOut?: boolean;
  error?: string;
}

export function useMageCatalog(enabled: boolean): MageCatalog | null {
  const [catalog, setCatalog] = useState<MageCatalog | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    apiFetch('/api/studio/mage/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MageCatalog | null) => { if (live && data) setCatalog(data); })
      .catch(() => { /* keep what we had */ });
    return () => { live = false; };
  }, [enabled]);
  return catalog;
}

interface Colors { panelBg: string; panelBorder: string; textMain: string; textMuted: string; accent: string }

export function MagePicker({ colors, catalog, mageModel, setMageModel }: {
  colors: Colors;
  catalog: MageCatalog | null;
  mageModel: string;
  setMageModel: (k: string) => void;
}) {
  const models = catalog?.models ?? [];
  const picked = models.find((m) => m.key === mageModel) ?? null;

  // Land on a real model once the list arrives, if the saved pick is gone.
  useEffect(() => {
    if (models.length && !picked) setMageModel(models[0].key);
  }, [models, picked, setMageModel]);

  // One group per architecture, in Mage's own order.
  // Packs (many pictures per ask, hundreds of Gems) sit in their own group at
  // the bottom, so a quick thumb never lands on one by accident.
  const groups: Array<{ arch: string; title: string; items: MageModel[] }> = [];
  for (const m of models.filter((x) => !x.pack)) {
    const g = groups.find((x) => x.arch === m.architecture);
    if (g) g.items.push(m); else groups.push({ arch: m.architecture, title: m.name.split(' · ')[0], items: [m] });
  }
  const packs = models.filter((x) => x.pack);
  if (packs.length) groups.push({ arch: '__packs', title: '⚠ Packs · many pictures per ask', items: packs });

  return (
    <div className="space-y-2">
      <div className={cn('flex items-center justify-between rounded-xl border px-3 py-2 text-sm', colors.panelBorder)}>
        <span className={colors.textMuted}>Your Gems</span>
        <span className="font-semibold" style={{ color: '#9fd8ff' }}>
          {catalog?.signedOut ? 'add your key under Keys' : catalog?.balance != null ? `${catalog.balance.toLocaleString()} 💎` : catalog ? 'unknown' : '…'}
        </span>
      </div>
      {catalog?.error && <p className={cn('text-xs', colors.textMuted)}>{catalog.error}</p>}
      {models.length > 0 && (
        <div>
          <label className={cn('block text-xs font-medium mb-1.5 uppercase tracking-wide', colors.textMuted)}>Mage Model</label>
          <select
            value={picked?.key ?? ''}
            onChange={(e) => {
              const key = e.target.value;
              const next = models.find((m) => m.key === key);
              if (next?.pack && !window.confirm(`${next.label} is a pack: ${next.gems ?? 'hundreds of'} Gems every time you paint with it. Pick it anyway?`)) return;
              setMageModel(key);
              // The house remembers it too, so pictures asked for in chat use it.
              void apiFetch('/api/studio/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mage_model: key }) }).catch(() => {});
            }}
            className={cn('w-full px-3 py-2 rounded-lg border text-sm', colors.panelBg, colors.panelBorder, colors.textMain, 'focus:outline-none focus:ring-2')}
            style={{ '--tw-ring-color': colors.accent } as CSSProperties}
          >
            {groups.map((g) => (
              <optgroup key={g.arch} label={g.title}>
                {g.items.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.pack ? `${m.name.split(' · ')[0]} · ${m.label}` : m.label}{m.gems != null ? ` · ~${m.gems} 💎` : ''}{m.maxRefs ? ` · ${m.maxRefs} refs` : ' · words only'}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {picked && (
            <p className={cn('mt-1 text-xs', colors.textMuted)}>
              {picked.maxRefs ? `Takes up to ${picked.maxRefs} reference picture${picked.maxRefs === 1 ? '' : 's'}.` : 'Paints from the words alone; reference pictures stay home.'}
              {picked.gems != null ? ` About ${picked.gems} Gems a picture; the exact price shows when it lands.` : ''}
              {picked.pack ? <span className="block font-semibold text-red-300">This is a pack: {picked.gems ?? 'hundreds of'} Gems every time.</span> : null}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
