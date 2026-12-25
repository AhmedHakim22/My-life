import React from 'react';
import { Check, ChevronLeft, MoreVertical, Plus } from 'lucide-react';

export const Tick: React.FC<{ on: boolean }> = ({ on }) => (
  <span
    className={`w-[26px] h-[26px] shrink-0 rounded-full border-2 grid place-items-center text-[var(--on)] ${
      on ? 'bg-[var(--accent)] border-[var(--accent)]' : 'border-[var(--miss)]'
    }`}
  >
    {on && <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />}
  </span>
);

interface RowProps {
  title: string;
  note?: string;
  /** With a value this row is ticked on tap. Without one it opens a page. */
  done?: boolean;
  onTap: () => void;
  onMore?: () => void;
  onAdd?: () => void;
}

/** One line of the day: tap to tick, or tap to open. */
export const Row: React.FC<RowProps> = ({ title, note, done, onTap, onMore, onAdd }) => (
  <div className="rounded-[18px] bg-[var(--panel)] flex items-center">
    <button
      type="button"
      onClick={onTap}
      aria-pressed={done}
      className={`flex-1 min-w-0 min-h-[60px] py-2.5 ps-3.5 ${onMore || onAdd ? 'pe-1' : 'pe-3.5'} flex items-center gap-3 text-start cursor-pointer`}
    >
      {done !== undefined && <Tick on={done} />}
      <span className="flex-1 min-w-0 break-words">
        <span dir="auto" className="block text-base font-semibold !text-right">{title}</span>
        {note && <span dir="auto" className="block text-sm text-[var(--muted)] !text-right">{note}</span>}
      </span>
      {done === undefined && <ChevronLeft className="w-[18px] h-[18px] shrink-0 text-[var(--muted)]" aria-hidden="true" />}
    </button>
    {onAdd && (
      <button type="button" onClick={onAdd} aria-label={`ضيف ${title} ليومك`} className="w-12 min-h-[60px] shrink-0 grid place-items-center text-[var(--accent)] cursor-pointer">
        <Plus className="w-5 h-5" />
      </button>
    )}
    {onMore && (
      <button type="button" onClick={onMore} aria-label={`خيارات ${title}`} className="w-11 min-h-[60px] shrink-0 grid place-items-center text-[var(--muted)] cursor-pointer">
        <MoreVertical className="w-5 h-5" />
      </button>
    )}
  </div>
);

export const Heading: React.FC<{ children: React.ReactNode; side?: string }> = ({ children, side }) => (
  <div className="flex items-baseline justify-between gap-3">
    <h2 className="arena-title text-xl">{children}</h2>
    {side && <span role="status" className="text-[15px] text-[var(--muted)]">{side}</span>}
  </div>
);

export const Fold: React.FC<{ title: string; side?: string; children: React.ReactNode }> = ({ title, side, children }) => (
  <details className="group">
    <summary className="min-h-[52px] px-4 rounded-[18px] border-[1.5px] border-[var(--line)] flex items-center gap-3 text-base font-semibold cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <span className="flex-1">{title}</span>
      {side && <span className="text-sm font-medium text-[var(--muted)]">{side}</span>}
      <ChevronLeft className="w-[18px] h-[18px] text-[var(--muted)] group-open:-rotate-90" aria-hidden="true" />
    </summary>
    <div className="pt-2 space-y-2">{children}</div>
  </details>
);
