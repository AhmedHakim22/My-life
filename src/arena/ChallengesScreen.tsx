import React, { useState } from 'react';
import { ChevronLeft, Lock, Plus } from 'lucide-react';
import { arenaApi, type ArenaChallenge, type Tier } from './api';
import { challengePhase, daysBetween, measure } from './compliance';
import { ProposalCard } from './ProposalCard';
import { Runner } from './Runner';
import { busyUntil, lockedBy, mineInTier, seriesSteps, shortDate, TIERS } from './tiers';
import { count, describeTiming, ShareToggle, WORSHIP_NOTE, type ArenaContext } from './ui';

const RULES: Record<Tier, string> = {
  SHORT: 'كل يوم محسوب، ومفيش يوم راحة.',
  MEDIUM: 'ليك يوم راحة كل أسبوع، والترتيب بيبدأ من جديد كل سبت.',
  LONG: 'حاجة صغيرة كل يوم، ومحطة كل 30 يوم. وليك يوم راحة كل أسبوع.'
};

const joinLabel = (c: ArenaChallenge, booking: boolean): string =>
  booking ? 'احجز مكانك' : c.peopleCount === 0 ? 'ابدأه إنت' : `انضم مع ${count(c.peopleCount, 'واحد', 'اتنين', 'أشخاص', 'شخص')}`;

/** Joins a challenge, or says exactly why it is closed to you now. */
export const JoinButton: React.FC<ArenaContext & { challenge: ArenaChallenge; share?: boolean; onJoined?: () => void }> = ({
  challenge,
  state,
  busy,
  run,
  share = false,
  onJoined
}) => {
  const locked = lockedBy(challenge, state);
  const until = locked ? null : busyUntil(challenge, state);
  if (locked || until) {
    return (
      <p className="min-h-[54px] px-4 py-2 rounded-[18px] bg-[var(--raise)] flex items-center justify-center gap-2 text-center text-[15px] font-semibold text-[var(--muted)]">
        <Lock className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
        {locked ? `تفتحلك لما تخلّص المحطة ${locked.step}، أو يوم ${shortDate(challenge.startDate)}` : `مكانك مشغول، يفضى يوم ${shortDate(until!)}`}
      </p>
    );
  }
  const booking = challengePhase(challenge, state) === 'UPCOMING';
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void run(() => arenaApi.join(challenge.id, share)).then(joined => joined && onJoined?.())}
      className="arena-btn arena-btn-main w-full"
    >
      {joinLabel(challenge, booking)}
    </button>
  );
};

const OpenChallenge: React.FC<ArenaContext & { challenge: ArenaChallenge; onOpen: () => void }> = ({ challenge, onOpen, ...context }) => {
  const [share, setShare] = useState(false);
  const canJoin = busyUntil(challenge, context.state) === null;
  return (
    <article className="arena-panel space-y-4">
      <button type="button" onClick={onOpen} className="w-full min-h-[44px] flex items-start gap-3 text-start cursor-pointer">
        <span className="flex-1 min-w-0">
          <span className="block arena-title text-xl break-words">{challenge.title}</span>
          <span className="block text-sm text-[var(--muted)]">{describeTiming(challenge, context.state)}</span>
        </span>
        <span className="text-3xl" aria-hidden="true">{challenge.icon}</span>
      </button>
      <ul className="space-y-1.5 list-disc ps-5 break-words">
        {challenge.tasks.map(t => <li key={t.id}>{t.title}</li>)}
      </ul>
      {challenge.isWorship ? <p className="text-sm text-[var(--muted)]">{WORSHIP_NOTE}</p> : canJoin && <ShareToggle checked={share} onChange={setShare} disabled={context.busy} />}
      <JoinButton {...context} challenge={challenge} share={share} onJoined={onOpen} />
    </article>
  );
};

export const ChallengesScreen: React.FC<ArenaContext & {
  tier: Tier;
  onTier: (tier: Tier) => void;
  onOpen: (id: string) => void;
  onOpenSeries: (id: string) => void;
  onEdit: (id: string) => void;
  onCreate: () => void;
  onInvite: () => void;
}> = ({ tier, onTier, onOpen, onOpenSeries, onEdit, onCreate, onInvite, ...context }) => {
  const { state } = context;
  const mineIn = (c: ArenaChallenge) => c.participants.find(p => p.userId === state.me);
  const published = state.challenges.filter(c => c.status === 'APPROVED');
  const proposals = state.challenges.filter(c => c.status !== 'APPROVED');
  const ended = (c: ArenaChallenge) => challengePhase(c, state) === 'ENDED';
  const { min, max } = TIERS.find(t => t.id === tier)!;
  const inTier = (c: ArenaChallenge) => c.durationDays >= min && c.durationDays <= max;
  const mine = published.filter(c => mineIn(c) && !ended(c) && inTier(c)).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const finished = published.filter(c => mineIn(c) && ended(c));
  const open = published
    .filter(c => !mineIn(c) && !ended(c) && !c.seriesId && inTier(c))
    .sort((a, b) => b.peopleCount - a.peopleCount);
  const series = Object.entries(state.series)
    .map(([id, title]) => ({ id, title, steps: seriesSteps(id, state) }))
    .filter(s => s.steps.some(c => !ended(c)));
  const canPost = state.isOwner || !proposals.some(c => c.status === 'PENDING');
  const { slots, tasks } = state.rules[tier];

  const row = (c: ArenaChallenge, note: string) => (
    <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="arena-panel w-full flex items-center gap-3.5 text-start cursor-pointer">
      <Runner avatar={state.people[state.me].avatar} size={56} ring={measure(c, mineIn(c)!, state, 'ALL').ring} />
      <span className="flex-1 min-w-0">
        <span className="block font-bold break-words">{c.title}</span>
        <span className="block text-sm text-[var(--muted)]">{note}</span>
      </span>
      <ChevronLeft className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
    </button>
  );

  return (
    <>
      <header className="flex items-center justify-between gap-3">
        <h1 className="arena-title text-[28px]">التحديات</h1>
        {canPost && (
          <button type="button" onClick={onCreate} className="arena-btn arena-btn-main !min-h-[46px] !px-4 !text-[15px]">
            <Plus className="w-5 h-5" />
            <span>{state.isOwner ? 'نزّل تحدي' : 'اقترح تحدي'}</span>
          </button>
        )}
      </header>

      {proposals.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">{state.isOwner ? `مستنيين موافقتك (${proposals.length})` : 'اقتراحك'}</h2>
          {proposals.map(p => <ProposalCard key={p.id} proposal={p} onEdit={() => onEdit(p.id)} {...context} />)}
        </section>
      )}

      <div role="group" aria-label="مدة التحدي" className="grid grid-cols-3 gap-2">
        {TIERS.map(t => {
          const current = mineInTier(t.id, state).filter(c => c.startDate <= state.today);
          const first = current[0];
          const day = first ? daysBetween(first.startDate, state.today) + 1 : 0;
          const places = state.rules[t.id].slots;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={tier === t.id}
              onClick={() => onTier(t.id)}
              className={`arena-panel !px-2 !py-3.5 border-2 flex flex-col gap-1 text-center cursor-pointer ${tier === t.id ? 'border-[var(--accent)]' : 'border-transparent'}`}
            >
              <span className="arena-title text-xl">{t.name}</span>
              <span className="text-[13px] text-[var(--muted)]">{t.range}</span>
              <span className="my-1 mx-1 h-2 rounded-full overflow-hidden bg-[var(--raise)]" aria-hidden="true">
                <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: first ? `${(day / first.durationDays) * 100}%` : 0 }} />
              </span>
              <span className="text-[13px] font-semibold">
                {!first ? 'مكانك فاضي' : places > 1 ? `${current.length} من ${places} أماكن` : `اليوم ${day} من ${first.durationDays}`}
              </span>
            </button>
          );
        })}
      </div>
      <p className="arena-panel text-[15px] leading-relaxed">
        {RULES[tier]} <span className="text-[var(--muted)]">لحد {count(tasks, 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')} في اليوم، و{count(slots, 'تحدي واحد', 'تحديين', 'تحديات', 'تحدي')} في نفس الوقت.</span>
      </p>

      {mine.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">تحدياتك</h2>
          {mine.map(c => row(c, describeTiming(c, state)))}
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-bold">{mine.length > 0 ? 'لما تخلّص اللي معاك' : 'اختار واحد وابدأ'}</h2>
        {open.map(c => <OpenChallenge key={c.id} challenge={c} {...context} onOpen={() => onOpen(c.id)} />)}
        {open.length === 0 && (
          <p className="arena-panel">
            {state.isOwner ? 'مفيش تحديات تانية في المدة دي. نزّل واحد واعزم ناس عليه.' : 'مفيش تحديات تانية في المدة دي دلوقتي. أول ما ينزل واحد هتلاقيه هنا.'}
          </p>
        )}
      </section>
      {series.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">سلاسل، كل محطة بتجهّزك للي بعدها</h2>
          {series.map(s => (
            <button key={s.id} type="button" onClick={() => onOpenSeries(s.id)} className="arena-panel w-full flex items-center gap-3.5 text-start cursor-pointer">
              <span className="w-14 text-3xl text-center" aria-hidden="true">{s.steps[0].icon}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold break-words">{s.title}</span>
                <span className="block text-sm text-[var(--muted)]">{count(s.steps.length, 'محطة واحدة', 'محطتين', 'محطات', 'محطة')}: {s.steps.map(c => c.durationDays).join(' ثم ')} يوم</span>
              </span>
              <ChevronLeft className="w-5 h-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            </button>
          ))}
        </section>
      )}
      {finished.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">خلصوا</h2>
          {finished.map(c => row(c, 'شوف النتيجة'))}
        </section>
      )}
      <button type="button" onClick={onInvite} className="arena-btn arena-btn-line w-full">اعزم ناس للساحة</button>
    </>
  );
};
