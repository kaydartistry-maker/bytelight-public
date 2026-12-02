// One reference drawer chip that shows its role: off, person (solid accent)
// or setting/prop (dashed accent, mountain icon). Shared by Create and the
// Spellbook cast screen.
import type { ReactNode } from 'react';
import { Mountain } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { RefRole } from './ref-picks';

export function refRoleTitle(role: RefRole, label: string): string {
  if (role === 'person') return `${label}: in it as a person. Tap again to make it the setting.`;
  if (role === 'setting') return `${label}: the setting or a prop. Tap again to take it out.`;
  return `${label}: tap to put them in it.`;
}

export function RefPickChip({ role, onClick, disabled, accent, offClassName, className, children }: {
  role: RefRole;
  onClick: () => void;
  disabled?: boolean;
  accent: string;
  /** Classes for the off state (border and text colors of the theme). */
  offClassName: string;
  /** Shape and size classes, so each screen keeps its own chip size. */
  className: string;
  /** The drawer's name (and any marker before it). */
  children: ReactNode;
}) {
  const style = role === 'person'
    ? { borderColor: accent, color: accent, backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)` }
    : role === 'setting'
      ? { borderColor: accent, color: accent, borderStyle: 'dashed' as const }
      : undefined;
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={role !== 'off'} data-role={role}
      className={cn('flex items-center gap-1 border transition-colors', className, role === 'off' ? offClassName : 'font-semibold')}
      style={style}>
      {role === 'setting' && <Mountain className="h-3 w-3 shrink-0" aria-label="setting" />}
      {children}
    </button>
  );
}
