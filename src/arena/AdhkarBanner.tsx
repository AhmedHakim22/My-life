import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, X } from 'lucide-react';
import { getCairoPrayerTimes } from '../engines/prayer';
import { adhkarAt, type AdhkarSet, type Dhikr } from './adhkar';
import { useCopy } from './CopyLine';
import { count } from './ui';

const STORE = 'mermah-adhkar-closed';

function setNow(): AdhkarSet | null {
  const now = new Date();
  const p = getCairoPrayerTimes(now);
  return adhkarAt(now, { fajr: p.fajr.time, dhuhr: p.dhuhr.time, asr: p.asr.time, maghrib: p.maghrib.time, isha: p.isha.time }, now.getDay() === 5);
}

const One: React.FC<{ dhikr: Dhikr }> = ({ dhikr }) => {
  const { copied, copy } = useCopy(dhikr.text);
  return (
    <>
      <p className="flex items-baseline justify-between gap-3">
        <b>{dhikr.title}</b>
        {dhikr.count && <span className="shrink-0 text-sm font-semibold">{count(dhikr.count, 'مرة', 'مرتين', 'مرات', 'مرة')}</span>}
      </p>
      <button type="button" onClick={copy} className="w-full rounded-[18px] p-4 bg-[var(--raise)] text-start cursor-pointer">
        <span lang="ar" className="block whitespace-pre-line text-[19px] leading-[2.1]">{dhikr.text}</span>
        <span aria-live="polite" className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-[var(--muted)]">
          {copied ? <Check className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
          {copied ? 'اتنسخ' : 'دوس عليه يتنسخ'}
        </span>
      </button>
      {dhikr.merit && <p className="text-[15px] leading-relaxed">{dhikr.merit}</p>}
      <p className="text-[13px] text-[var(--muted)]">{dhikr.source}</p>
    </>
  );
};

/** One line at the top. It opens only when tapped, and stays closed until the next time of day once dismissed. */
export const AdhkarBanner: React.FC<{ today: string }> = ({ today }) => {
  const [current, setCurrent] = useState(setNow);
  const [closed, setClosed] = useState(() => localStorage.getItem(STORE));
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const banner = useRef<HTMLElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setCurrent(old => {
      const next = setNow();
      return next?.slot === old?.slot ? old : next;
    }), 60_000);
    return () => clearInterval(timer);
  }, []);
  const slot = current?.slot;
  useEffect(() => {
    setAt(0);
    setOpen(false);
  }, [slot]);

  const key = `${today} ${slot}`;
  if (!current || closed === key) return null;
  const dismiss = () => {
    localStorage.setItem(STORE, key);
    setClosed(key);
  };
  // Texts differ in length, so each one starts where the last one started.
  const turnTo = (n: number) => {
    setAt(n);
    banner.current?.scrollIntoView({ block: 'start' });
  };
  const { items, title, line } = current;
  const shown = Math.min(at, items.length - 1);
  const last = shown === items.length - 1;
  return (
    <aside ref={banner} aria-label={title} className="scroll-mt-4 rounded-[20px] border-[1.5px] border-[var(--line)]">
      <div className="flex items-center">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex-1 min-w-0 min-h-[60px] py-3 ps-4 flex items-center gap-3 text-start cursor-pointer">
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-semibold text-[var(--accent)]">{title}</span>
            <span lang="ar" className="mt-1.5 block text-[15px] leading-loose">{line}</span>
          </span>
          <ChevronDown className={`w-5 h-5 shrink-0 text-[var(--muted)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        <button type="button" onClick={dismiss} aria-label={`اقفل ${title}`} className="w-12 h-[60px] shrink-0 grid place-items-center text-[var(--muted)] cursor-pointer"><X className="w-5 h-5" /></button>
      </div>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <One key={items[shown].id} dhikr={items[shown]} />
          <div className="flex items-center gap-3">
            {shown > 0 && <button type="button" onClick={() => turnTo(shown - 1)} className="arena-btn arena-btn-line !min-h-[48px]">اللي قبله</button>}
            <button type="button" onClick={() => (last ? dismiss() : turnTo(shown + 1))} className="arena-btn arena-btn-main !min-h-[48px] flex-1">{last ? 'خلصت، تقبّل الله' : 'اللي بعده'}</button>
          </div>
          {items.length > 1 && <p className="text-center text-[13px] text-[var(--muted)]">{shown + 1} من {items.length}</p>}
        </div>
      )}
    </aside>
  );
};
