import React from 'react';
import { ArrowRight, Moon } from 'lucide-react';
import { arenaApi, type ArenaChallenge, type Tier } from './api';
import { JoinButton } from './ChallengesScreen';
import { challengePhase } from './compliance';
import { busyUntil, tierOf } from './tiers';
import { describeTiming, WORSHIP_NOTE, type ArenaContext } from './ui';

/** What each length does for you in a kit. */
export const KIT_ROLE: Record<Tier, string> = { SHORT: 'تديك دفعة', MEDIUM: 'يعلّي مستواك', LONG: 'تثبّت العادة' };

/** One challenge of each length that complete each other. Take one, or all three. */
export const KitScreen: React.FC<ArenaContext & {
  title: string;
  parts: ArenaChallenge[];
  onBack: () => void;
  onOpen: (id: string) => void;
}> = ({ title, parts, onBack, onOpen, ...context }) => {
  const { state, busy, run } = context;
  const isMine = (c: ArenaChallenge) => c.participants.some(p => p.userId === state.me);
  const open = parts.filter(c => !isMine(c) && challengePhase(c, state) !== 'ENDED' && busyUntil(c, state) === null);
  const isNewHere = !state.challenges.some(c => c.participants.some(p => p.userId === state.me && p.completedDays.length > 0));
  const takesAll = parts.length === 3 && open.length === 3;
  return (
    <>
      <button type="button" onClick={onBack} aria-label="ارجع" className="arena-round"><ArrowRight className="w-6 h-6" /></button>
      <header>
        <h1 className="arena-title text-[28px] break-words">{title}</h1>
        <p className="text-[15px] text-[var(--muted)]">3 تحديات بتكمّل بعض. خد واحد، أو خدهم كلهم.</p>
      </header>
      {takesAll && (
        <section className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                for (const c of open) await arenaApi.join(c.id, false);
              })
            }
            className="arena-btn arena-btn-main w-full"
          >
            ابدأ التلاتة مع بعض
          </button>
          {isNewHere && <p className="text-center text-sm text-[var(--muted)]">أول مرة؟ ابدأ بالجولة بس، وزوّد الباقي بعدين.</p>}
        </section>
      )}
      <ol className="space-y-3">
        {parts.map(c => {
          const tier = tierOf(c.durationDays);
          return (
            <li key={c.id} className="arena-panel space-y-3">
              <div>
                <h2 className="flex items-baseline justify-between gap-3">
                  <span className="arena-title text-xl">{tier.name}</span>
                  <span className="text-sm font-semibold text-[var(--accent)]">{KIT_ROLE[tier.id]}</span>
                </h2>
                <p className="text-sm text-[var(--muted)]">{describeTiming(c, state)}</p>
              </div>
              <ul className="space-y-1 break-words">{c.tasks.map(t => <li key={t.id} className="font-semibold">{t.title}</li>)}</ul>
              {isMine(c) ? (
                <button type="button" onClick={() => onOpen(c.id)} className="arena-btn arena-btn-line w-full">إنت فيه، افتحه</button>
              ) : (
                challengePhase(c, state) !== 'ENDED' && <JoinButton {...context} challenge={c} quiet={takesAll} />
              )}
            </li>
          );
        })}
      </ol>
      {parts.some(c => c.isWorship) && (
        <p className="arena-panel flex gap-3 text-[15px] leading-relaxed">
          <Moon className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          {WORSHIP_NOTE}
        </p>
      )}
      <p className="text-[15px] leading-relaxed text-[var(--muted)]">لو نفس المهمة في تحديين، علّم عليها مرة وتتحسب في الاتنين.</p>
    </>
  );
};
