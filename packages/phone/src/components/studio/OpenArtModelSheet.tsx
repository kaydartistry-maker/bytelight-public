// The OpenArt model sheet: Pictures / Video tabs, live from OpenArt, the owner's
// stars pinned on top, then OpenArt's own order. Prices show on every row but
// never organize the list.
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { RefreshCw, Star, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ThemeColors } from '../../lib/theme';
import {
  hasSound, isNewModel, modesFor, orderModels, priceLine, usesFaces,
  type CatalogModel, type OpenArtCatalog, type OpenArtMedia, type SheetOrder,
} from './openart';

interface Props {
  colors: ThemeColors;
  catalog: OpenArtCatalog | null;
  loading: boolean;
  favorites: string[];
  toggleFavorite: (id: string) => void;
  selected: { media: OpenArtMedia; id: string } | null;
  initialMedia: OpenArtMedia;
  onPick: (media: OpenArtMedia, id: string) => void;
  onClose: () => void;
  onRefresh: () => void;
}

function Badge({ children, tone }: { children: ReactNode; tone: 'new' | 'face' | 'sound' }) {
  const style = tone === 'new'
    ? { background: 'rgba(255,122,198,.9)', color: '#2a0d1f' }
    : tone === 'face'
      ? { background: 'rgba(95,224,196,.2)', color: '#5fe0c4' }
      : { background: 'rgba(245,201,106,.18)', color: '#f5c96a' };
  return <span className="ml-1 inline-block rounded-md px-1.5 py-px align-middle text-[9px] font-bold uppercase tracking-wide" style={style}>{children}</span>;
}

export function OpenArtModelSheet({
  colors, catalog, loading, favorites, toggleFavorite, selected, initialMedia, onPick, onClose, onRefresh,
}: Props) {
  const [media, setMedia] = useState<OpenArtMedia>(initialMedia);
  const [order, setOrder] = useState<SheetOrder>('favorites');
  const [facesOnly, setFacesOnly] = useState(false);
  const [soundOnly, setSoundOnly] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);

  const all = catalog?.models ?? [];
  const counts = useMemo(() => ({
    image: all.filter((m) => modesFor(m, 'image').length > 0).length,
    video: all.filter((m) => modesFor(m, 'video').length > 0).length,
  }), [all]);

  const rows = useMemo(() => {
    const fav = new Set(favorites);
    let list = all.filter((m) => modesFor(m, media).length > 0);
    if (facesOnly) list = list.filter((m) => usesFaces(m, media));
    if (soundOnly && media === 'video') list = list.filter(hasSound);
    if (starredOnly) list = list.filter((m) => fav.has(m.id));
    return orderModels(list, favorites, order);
  }, [all, media, facesOnly, soundOnly, starredOnly, favorites, order]);

  const chip = (on: boolean) => cn('rounded-full border px-2.5 py-1 text-xs transition-colors', on ? 'font-semibold' : cn(colors.panelBorder, colors.textMuted));
  const chipStyle = (on: boolean) => (on ? { backgroundColor: colors.accent, borderColor: colors.accent, color: 'var(--bytelight-on-accent)' } : undefined);
  const favSet = new Set(favorites);

  const row = (m: CatalogModel) => {
    const price = priceLine(m, media);
    const isSel = selected?.id === m.id && selected.media === media;
    const anyAffordable = modesFor(m, media).some((x) => x.affordable);
    return (
      <div key={m.id}
        className={cn('mb-1.5 flex items-start gap-2 rounded-2xl border p-2.5', isSel ? '' : colors.panelBorder, !anyAffordable && 'opacity-50')}
        style={isSel ? { borderColor: colors.accent, background: 'rgba(95,224,196,.08)' } : { background: 'rgba(255,255,255,.03)' }}>
        <button type="button" onClick={() => toggleFavorite(m.id)} className="mt-0.5 p-0.5" title={favSet.has(m.id) ? 'Unstar' : 'Star'}
          aria-label={favSet.has(m.id) ? `Unstar ${m.name}` : `Star ${m.name}`}>
          <Star className="h-4 w-4" fill={favSet.has(m.id) ? 'currentColor' : 'none'} style={{ color: favSet.has(m.id) ? colors.accent : undefined }} />
        </button>
        <button type="button" onClick={() => { onPick(media, m.id); onClose(); }} className="flex min-w-0 flex-1 items-start gap-2 text-left">
          <div className="min-w-0 flex-1">
            <div className={cn('text-sm font-semibold', colors.textMain)}>
              {m.name}
              {isNewModel(m.id) && <Badge tone="new">New</Badge>}
              {media === 'video' && usesFaces(m, media) && <Badge tone="face">Faces</Badge>}
              {media === 'video' && hasSound(m) && <Badge tone="sound">Sound</Badge>}
            </div>
            <div className={cn('text-xs', colors.textMuted)}>{m.description}</div>
          </div>
          <div className="shrink-0 text-right text-xs font-semibold" style={{ color: '#f5c96a' }}>
            {price.base !== null ? `${price.base} ✦` : ''}
            {price.withRefs !== null && <div className={cn('text-[10px] font-normal', colors.textMuted)}>{price.withRefs} w/ refs</div>}
          </div>
        </button>
      </div>
    );
  };

  // Portalled to the body: the Create panel's frosted glass (backdrop-filter)
  // would otherwise trap a fixed sheet inside the panel.
  return createPortal(
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] flex items-end bg-black/60">
      <div className="absolute inset-0" onClick={onClose} />
      <motion.div initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }}
        className={cn('relative flex max-h-[85vh] w-full flex-col rounded-t-3xl border p-4 pb-[calc(var(--sab)+1rem)] backdrop-blur-xl', colors.panelBg, colors.panelBorder)}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className={cn('text-base font-semibold', colors.textMain)}>OpenArt models</h2>
            <p className={cn('text-[11px]', colors.textMuted)}>
              {catalog?.signedOut
                ? 'OpenArt isn\'t signed in on the house yet, so renders here will fail. This is the older saved list until it is.'
                : catalog?.stale
                ? 'OpenArt didn\'t answer, so this is the older saved list. Prices may be out of date.'
                : 'Live from OpenArt. New models show up on their own.'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onRefresh} className={cn('rounded-full p-2', colors.textMuted)} title="Refresh from OpenArt">
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            </button>
            <button type="button" onClick={onClose} className={cn('rounded-full p-2', colors.textMuted)}><X className="h-4 w-4" /></button>
          </div>
        </div>

        <div className="mb-2 flex gap-1.5">
          {(['image', 'video'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMedia(m)}
              className={cn('flex-1 rounded-xl border py-2 text-sm', media === m ? cn(colors.textMain, 'font-semibold') : cn(colors.panelBorder, colors.textMuted))}
              style={media === m ? { borderColor: colors.accent, background: 'rgba(255,255,255,.06)' } : undefined}>
              {m === 'image' ? 'Pictures' : 'Video'} {counts[m]}
            </button>
          ))}
        </div>

        <div className="mb-2 flex flex-wrap gap-1.5">
          <button type="button" className={chip(starredOnly)} style={chipStyle(starredOnly)} onClick={() => setStarredOnly(!starredOnly)}>★ Favorites</button>
          <button type="button" className={chip(facesOnly)} style={chipStyle(facesOnly)} onClick={() => setFacesOnly(!facesOnly)}>Uses our faces</button>
          {media === 'video' && (
            <button type="button" className={chip(soundOnly)} style={chipStyle(soundOnly)} onClick={() => setSoundOnly(!soundOnly)}>Has sound</button>
          )}
          <button type="button" className={chip(order === 'az')} style={chipStyle(order === 'az')} onClick={() => setOrder(order === 'az' ? 'favorites' : 'az')}>A–Z</button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {!catalog && loading && <p className={cn('py-8 text-center text-xs', colors.textMuted)}>Asking OpenArt…</p>}
          {catalog && rows.length === 0 && <p className={cn('py-8 text-center text-xs', colors.textMuted)}>Nothing matches those filters.</p>}
          {rows.map(row)}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
