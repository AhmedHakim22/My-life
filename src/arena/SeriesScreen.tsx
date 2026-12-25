import React from 'react';
import { ArrowRight, Check, Lock, Moon } from 'lucide-react';
import type { ArenaChallenge } from './api';
import { JoinButton } from './ChallengesScreen';
import { challengePhase, lastDay } from './compliance';
import { daysToOpenNext, lockedBy, shortDate, tierOf } from './tiers';
import { countDays, WORSHIP_NOTE, type ArenaContext } from './ui';

/** The steps of a series from top to bottom, with your place on the way. */
export const SeriesScreen: React.FC<ArenaContext & {
  title: string;
  steps: ArenaChallenge[];
  onBack: () => void;
  onOpen: (id: string) => void;
}> = ({ title, steps, onBack, onOpen, ...context }) => {
  const { state } = context;
  return (
    <>
      <button type="button" onClick={onBack} aria-label="ارجع" className="arena-round"><ArrowRight className="w-6 h-6" /></button>
      <header>
        <h1 className="arena-title text-[28px] break-words">{title}</h1>
        <p className="text-[15px] text-[var(--muted)]">كل محطة بتجهّزك للي بعدها.</p>
      </header>
      <ol>
        {steps.map((step, i) => {
          const me = step.participants.find(p => p.userId === state.me);
          const done = me?.completedDays.length ?? 0;
          const needed = daysToOpenNext(step.durationDays);
          const passed = done >= needed;
          const phase = challengePhase(step, state);
          const locked = lockedBy(step, state) !== null;
          const isNow = !passed && phase === 'RUNNING';
          return (
            <li key={step.id} className="flex gap-3.5">
              <div className="shrink-0 flex flex-col items-center" aria-hidden="true">
                <span
                  className={`w-11 h-11 rounded-full grid place-items-center text-[17px] font-extrabold ${passed ? 'bg-[var(--accent)] text-[var(--on)]' : isNow ? 'border-[3px] border-[var(--accent)]' : 'bg-[var(--panel)] text-[var(--muted)]'}`}
                >
                  {passed ? <Check className="w-6 h-6 stroke-[3]" /> : locked ? <Lock className="w-5 h-5" /> : step.step}
                </span>
                {i < steps.length - 1 && <span className={`flex-1 w-1 ${passed ? 'bg-[var(--accent)]' : 'bg-[var(--line)]'}`} />}
              </div>
              <div className={`flex-1 min-w-0 mb-3.5 arena-panel space-y-3 border-2 ${isNow ? 'border-[var(--accent)]' : 'border-transparent'}`}>
                <div>
                  <h2 className="font-bold">{tierOf(step.durationDays).name}: {countDays(step.durationDays)}</h2>
                  <p className="text-sm text-[var(--muted)]">{shortDate(step.startDate)} لـ{shortDate(lastDay(step))}</p>
                  {step.tasks.map(t => <p key={t.id} className="mt-1.5 arena-title text-lg break-words">{t.title}</p>)}
                </div>
                {me && phase !== 'UPCOMING' && (
                  <div className="space-y-2">
                    <span className="block h-2 rounded-full overflow-hidden bg-[var(--raise)]" aria-hidden="true">
                      <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${(done / step.durationDays) * 100}%` }} />
                    </span>
                    <p className="text-[15px]">
                      خلّصت {done} من {step.durationDays}
                      {!passed && phase === 'RUNNING' && i < steps.length - 1 && `. خلّص ${countDays(needed)} والمحطة الجاية تفتحلك.`}
                    </p>
                  </div>
                )}
                {phase !== 'ENDED' &&
                  (me ? (
                    <button type="button" onClick={() => onOpen(step.id)} className={`arena-btn w-full ${phase === 'RUNNING' ? 'arena-btn-main' : 'arena-btn-line'}`}>
                      {phase === 'RUNNING' ? 'مهام النهارده' : 'مكانك محجوز'}
                    </button>
                  ) : (
                    <JoinButton {...context} challenge={step} />
                  ))}
                {phase === 'ENDED' && !me && <p className="text-[15px] text-[var(--muted)]">المحطة دي خلصت.</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {steps[0]?.isWorship && (
        <p className="arena-panel flex gap-3 text-[15px] leading-relaxed">
          <Moon className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          {WORSHIP_NOTE}
        </p>
      )}
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">لو فاتك أيام كتير، ولا يهمك: المحطة الجاية بتفتح للكل يوم بدايتها، ونقطك مش بتضيع.</p>
    </>
  );
};
