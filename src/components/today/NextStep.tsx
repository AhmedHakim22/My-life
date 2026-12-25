import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { minutesLabel } from '../../engines/dayPlan';
import type { Task } from '../../types';

export interface Focus {
  task: Task;
  startedAt: number;
}

const FOCUS_KEY = 'masaar_focus_v1';
const FOCUS_LASTS = 4 * 3600000;

/** The running timer survives closing the app, for a few hours. It stays on this device. */
export function readFocus(): Focus | null {
  try {
    const focus = JSON.parse(localStorage.getItem(FOCUS_KEY) ?? 'null') as Focus | null;
    return focus && Date.now() - focus.startedAt < FOCUS_LASTS ? focus : null;
  } catch {
    return null;
  }
}

export function saveFocus(focus: Focus | null): void {
  if (focus) localStorage.setItem(FOCUS_KEY, JSON.stringify(focus));
  else localStorage.removeItem(FOCUS_KEY);
}

const Countdown: React.FC<{ focus: Focus }> = ({ focus }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const total = focus.task.estimatedMinutes * 60;
  const left = Math.max(0, total - Math.floor((now - focus.startedAt) / 1000));

  return (
    <div className="mt-4 space-y-2">
      <p role="timer" className="text-4xl font-extrabold tabular-nums" dir="ltr">
        {left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'الوقت خلص'}
      </p>
      <div className="h-2 rounded-full bg-[var(--on)]/20 overflow-hidden">
        <div className="h-full rounded-full bg-[var(--on)]" style={{ width: `${total ? ((total - left) / total) * 100 : 100}%` }} />
      </div>
    </div>
  );
};

interface NextStepProps {
  task: Task;
  title: string;
  note: string;
  /** "Until Maghrib" */
  until: string;
  why: string;
  focus: Focus | null;
  onStart: () => void;
  onStop: () => void;
  onDone: () => void;
  onLater: () => void;
}

/** The one thing to do now. */
export const NextStep: React.FC<NextStepProps> = ({ task, title, note, until, why, focus, onStart, onStop, onDone, onLater }) => (
  <section aria-label="خطوتك دلوقتي" className="arena-hero">
    <p className="text-[15px] font-semibold">دلوقتي، {until}</p>
    <h2 className="mt-1.5 text-[25px] font-extrabold leading-[1.4] break-words">{title}</h2>
    {note && <p dir="auto" className="mt-0.5 text-base font-semibold !text-right break-words">{note}</p>}
    {focus && <Countdown focus={focus} />}
    <div className="mt-4 flex gap-2.5">
      <button type="button" onClick={focus ? onDone : onStart} className="arena-btn flex-1 !px-2 bg-[var(--on)] text-white !text-base min-[360px]:!text-[17px] whitespace-nowrap">
        {focus ? (
          <>
            <Check className="w-5 h-5" aria-hidden="true" />
            <span>خلّصتها</span>
          </>
        ) : (
          `ابدأ ${minutesLabel(task.estimatedMinutes)}`
        )}
      </button>
      <button type="button" onClick={focus ? onStop : onLater} className="arena-btn border-[1.5px] border-[var(--on)] !px-3 min-[360px]:!px-4 whitespace-nowrap">
        {focus ? 'وقّف' : 'مش دلوقتي'}
      </button>
    </div>
    <div className="mt-1 -mb-2 flex flex-wrap items-start gap-x-5 text-[15px] font-semibold">
      {!focus && (
        <button type="button" onClick={onDone} className="min-h-[44px] underline underline-offset-4 cursor-pointer">
          خلّصتها خلاص
        </button>
      )}
      {why && (
        <details className="open:basis-full">
          <summary className="min-h-[44px] flex items-center underline underline-offset-4 cursor-pointer">ليه دي بالذات؟</summary>
          <p className="pb-3 leading-relaxed font-medium">{why}</p>
        </details>
      )}
    </div>
  </section>
);
