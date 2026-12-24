import React, { useState } from 'react';
import { Check, Flame, PartyPopper, Share2 } from 'lucide-react';
import { getArabicDayFromDate } from '../lib/dateUtils';
import { fireConfettiSuccess } from '../lib/confetti';
import { arenaApi, type ArenaChallenge, type ArenaState } from './api';
import { addDays, challengePhase, dayState, daysBetween, isDayOpen, lastDay, standings, weekStart, type DayState } from './compliance';
import { ShareToggle, Track, type ArenaContext } from './ui';

function describeTiming(challenge: ArenaChallenge, state: ArenaState): string {
  const { startDate, durationDays } = challenge;
  switch (challengePhase(challenge, state)) {
    case 'UPCOMING': {
      const wait = daysBetween(state.today, startDate);
      return `${durationDays} يوم، يبدأ ${wait === 1 ? 'بكرة' : `بعد ${wait} يوم`}`;
    }
    case 'ENDED':
      return `خلص، كان ${durationDays} يوم`;
    default:
      return `اليوم ${Math.min(durationDays, daysBetween(startDate, state.today) + 1)} من ${durationDays}`;
  }
}

const TileHeader: React.FC<{ challenge: ArenaChallenge; state: ArenaState }> = ({ challenge, state }) => (
  <header className="flex items-start gap-3">
    <div className="min-w-0 flex-1">
      <h3 className="arena-title text-2xl break-words">{challenge.title}</h3>
      <p className="text-sm font-medium">{describeTiming(challenge, state)}</p>
    </div>
    <span className="text-4xl" aria-hidden="true">{challenge.icon}</span>
  </header>
);

/** Today's tasks. Finishing the last one moves you a step on the track. */
const DailyTasks: React.FC<ArenaContext & { challenge: ArenaChallenge }> = ({ challenge, state, busy, run }) => {
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const me = challenge.participants.find(p => p.userId === state.me);
  if (!me) return null;

  const days = [state.today, addDays(state.today, -1)].filter(
    d => isDayOpen(d, state) && dayState(d, challenge, me, state) !== 'OUTSIDE'
  );
  if (days.length === 0) return null;
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : days[0];
  const doneTasks = me.recentTasks?.[day] ?? [];

  const toggle = async (taskId: string) => {
    const done = !doneTasks.includes(taskId);
    const finishesDay = done && doneTasks.length + 1 === challenge.tasks.length;
    if ((await run(() => arenaApi.check(challenge.id, day, taskId, done))) && finishesDay) fireConfettiSuccess();
  };

  return (
    <section className="space-y-2" aria-label="مهامك">
      {days.length > 1 && (
        <div className="flex gap-4">
          {days.map(d => (
            <button
              key={d}
              type="button"
              aria-pressed={d === day}
              onClick={() => setPickedDay(d)}
              className={`min-h-[44px] text-sm font-bold cursor-pointer ${d === day ? 'underline decoration-[3px] underline-offset-8' : 'opacity-75'}`}
            >
              {d === state.today ? 'النهارده' : 'امبارح، لحد الظهر'}
            </button>
          ))}
        </div>
      )}
      {challenge.tasks.map(task => {
        const done = doneTasks.includes(task.id);
        return (
          <button
            key={task.id}
            type="button"
            role="checkbox"
            aria-checked={done}
            disabled={busy}
            onClick={() => void toggle(task.id)}
            className={`w-full min-h-[56px] px-3 rounded-2xl flex items-center gap-3 text-right text-base font-bold cursor-pointer ${
              done ? 'bg-[var(--ink)] text-white' : 'bg-white/45'
            }`}
          >
            <span className={`w-7 h-7 shrink-0 rounded-full grid place-items-center ${done ? 'bg-[var(--tile)] text-[var(--ink)]' : 'border-[2.5px] border-[var(--ink)]'}`}>
              {done && <Check className="w-4 h-4 stroke-[3.5]" />}
            </span>
            <span className="flex-1">{task.title}</span>
          </button>
        );
      })}
    </section>
  );
};

const JoinSection: React.FC<ArenaContext & { challenge: ArenaChallenge; onJoined?: () => void }> = ({ challenge, state, busy, run, onJoined }) => {
  const [share, setShare] = useState(false);
  if (challengePhase(challenge, state) === 'ENDED') return null;
  const count = challenge.participants.length;
  return (
    <section className="space-y-3">
      <ul className="space-y-1.5 text-base font-medium list-disc pr-5">
        {challenge.tasks.map(t => <li key={t.id}>{t.title}</li>)}
      </ul>
      <ShareToggle checked={share} onChange={setShare} disabled={busy} />
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => arenaApi.join(challenge.id, share)).then(joined => joined && onJoined?.())}
        className="arena-btn arena-btn-ink w-full"
      >
        {count === 0 ? 'ابدأه إنت' : count === 1 ? 'انضم، فيه واحد مستنيك' : `انضم مع ${count} تانيين`}
      </button>
    </section>
  );
};

/** One coloured tile: the track, then the single thing you can do now. */
export const ChallengeTile: React.FC<ArenaContext & {
  challenge: ArenaChallenge;
  onOpen?: () => void;
  onJoined?: () => void;
}> = ({ challenge, onOpen, onJoined, ...context }) => {
  const isIn = challenge.participants.some(p => p.userId === context.state.me);
  return (
    <article className={`arena-tile arena-${challenge.color} space-y-3`}>
      <TileHeader challenge={challenge} state={context.state} />
      {challenge.participants.length > 0 && <Track challenge={challenge} state={context.state} />}
      {!onOpen && challengePhase(challenge, context.state) === 'RUNNING' && challenge.participants.length > 0 && (
        <p className="text-sm font-medium">كل يوم تخلّصه بخطوة. الخط الغامق هو اللي ماشي من غير ما يفوّت يوم.</p>
      )}
      {isIn ? <DailyTasks challenge={challenge} {...context} /> : <JoinSection challenge={challenge} onJoined={onJoined} {...context} />}
      {onOpen && (
        <button type="button" onClick={onOpen} className="arena-btn arena-btn-line w-full">
          شوف الترتيب
        </button>
      )}
    </article>
  );
};

const DAY_LETTERS = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'];
const DAY_LOOK: Record<DayState, { className: string; label: string }> = {
  DONE: { className: 'bg-[var(--tile)] text-[var(--ink)]', label: 'خلّص' },
  MISSED: { className: 'bg-[#0f1830] text-[var(--muted)] line-through', label: 'فات' },
  OPEN: { className: 'border-2 border-dashed border-[var(--tile)] text-white', label: 'لسه مفتوح' },
  FUTURE: { className: 'border border-[var(--line)] text-[var(--muted)]', label: 'لسه مجاش' },
  OUTSIDE: { className: 'text-[#5d6b8f]', label: 'مش محسوب' }
};

const RANKS_SHOWN = 20;

const Ranking: React.FC<ArenaContext & { challenge: ArenaChallenge }> = ({ challenge, state, busy, run }) => {
  const [showAll, setShowAll] = useState(false);
  const phase = challengePhase(challenge, state);
  const iAmIn = challenge.participants.some(p => p.userId === state.me);
  const firstDay = weekStart(phase === 'ENDED' ? lastDay(challenge) : state.today);
  const ranked = standings(challenge, state);
  const shown = showAll ? ranked : ranked.filter((row, i) => i < RANKS_SHOWN || row.participant.userId === state.me);
  const week = DAY_LETTERS.map((letter, i) => ({ letter, date: addDays(firstDay, i) }));

  return (
    <section className={`arena-panel arena-${challenge.color} space-y-4`}>
      <div>
        <h3 className="arena-title text-xl text-white">{phase === 'ENDED' ? 'الترتيب النهائي' : 'التزام الأسبوع'}</h3>
        {phase !== 'ENDED' && <p className="text-sm text-[var(--muted)]">الترتيب بيبدأ من جديد كل سبت.</p>}
      </div>
      <ol className="space-y-5">
        {shown.map(({ participant, rank, compliance, streak }) => {
          const person = state.people[participant.userId];
          if (!person) return null;
          const isMe = participant.userId === state.me;
          const cheers = challenge.cheersToday.filter(c => c.to === participant.userId);
          const cheered = cheers.some(c => c.from === state.me);
          const shared = !isMe && participant.sharesDetails ? participant.recentTasks?.[state.today] ?? [] : [];
          return (
            <li key={participant.userId} className="space-y-2">
              <div className="flex items-center gap-3">
                <span className="arena-title w-6 text-center text-2xl text-white">{rank ?? '–'}</span>
                <span className="w-10 h-10 shrink-0 rounded-full bg-white grid place-items-center text-2xl" aria-hidden="true">{person.avatar}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-white truncate">{person.name}{isMe && ' (أنت)'}</p>
                  <p className="text-sm text-[var(--muted)] flex flex-wrap gap-x-3">
                    {phase === 'RUNNING' && <span>{participant.completedDays.includes(state.today) ? 'خلّص النهارده' : 'لسه النهارده'}</span>}
                    {streak > 1 && (
                      <span className="flex items-center gap-1 text-white">
                        <Flame className="w-4 h-4" /> {streak} ورا بعض
                      </span>
                    )}
                  </p>
                </div>
                <span className="arena-title text-2xl text-white" dir="ltr">{compliance.percent === null ? '–' : `${compliance.percent}%`}</span>
              </div>
              <div className="flex items-center gap-2 pr-9">
                <div className="grid grid-cols-7 gap-1 flex-1">
                  {week.map(({ letter, date }) => {
                    const look = DAY_LOOK[dayState(date, challenge, participant, state)];
                    return (
                      <span
                        key={date}
                        role="img"
                        aria-label={`${getArabicDayFromDate(date)}: ${look.label}`}
                        className={`h-8 rounded-lg grid place-items-center text-sm font-bold ${look.className}`}
                      >
                        {letter}
                      </span>
                    );
                  })}
                </div>
                {phase === 'RUNNING' && iAmIn && !isMe && (
                  <button
                    type="button"
                    disabled={busy || cheered}
                    aria-label={cheered ? `شجّعت ${person.name} النهارده` : `شجّع ${person.name}`}
                    onClick={() => void run(() => arenaApi.cheer(challenge.id, participant.userId))}
                    className={`w-14 h-11 shrink-0 rounded-xl flex items-center justify-center gap-1 text-sm font-bold ${
                      cheered ? 'bg-[var(--tile)] text-[var(--ink)]' : 'border-[1.5px] border-[var(--line)] text-white cursor-pointer'
                    }`}
                  >
                    <PartyPopper className="w-5 h-5" />
                    {cheers.length > 0 && cheers.length}
                  </button>
                )}
              </div>
              {isMe && cheers.length > 0 && (
                <p className="pr-9 text-sm text-white">
                  {cheers.map(c => state.people[c.from]?.name).filter(Boolean).join('، ')} بيشجّعك النهارده
                </p>
              )}
              {shared.length > 0 && (
                <p className="pr-9 text-sm text-[var(--muted)]">{challenge.tasks.filter(t => shared.includes(t.id)).map(t => t.title).join('، ')}</p>
              )}
            </li>
          );
        })}
      </ol>
      {shown.length < ranked.length && (
        <button type="button" onClick={() => setShowAll(true)} className="arena-btn arena-btn-line w-full">
          شوف الـ{ranked.length} كلهم
        </button>
      )}
    </section>
  );
};

export const ChallengeDetail: React.FC<ArenaContext & { challenge: ArenaChallenge; onShare: () => void; onClosed: () => void }> = ({
  challenge,
  onShare,
  onClosed,
  ...context
}) => {
  const { state, busy, run } = context;
  const me = challenge.participants.find(p => p.userId === state.me);
  const isRunning = challengePhase(challenge, state) !== 'ENDED';

  return (
    <div className="space-y-4">
      <ChallengeTile challenge={challenge} {...context} />
      {isRunning && (
        <button type="button" onClick={onShare} className="arena-btn arena-btn-light w-full">
          <Share2 className="w-5 h-5" />
          <span>اعزم حد على التحدي</span>
        </button>
      )}
      {challenge.participants.length > 0 && <Ranking challenge={challenge} {...context} />}
      {me && isRunning && (
        <div className="arena-panel text-white">
          <ShareToggle checked={me.sharesDetails} disabled={busy} onChange={share => void run(() => arenaApi.join(challenge.id, share))} />
        </div>
      )}
      <div className="flex flex-wrap gap-x-6">
        {me && isRunning && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('تخرج من التحدي؟ لو رجعت، أيامك اللي فاتت هتفضل محسوبة.')) {
                void run(() => arenaApi.leave(challenge.id)).then(left => left && onClosed());
              }
            }}
            className="min-h-[44px] text-sm font-bold text-[var(--muted)] underline underline-offset-4 cursor-pointer"
          >
            اخرج من التحدي
          </button>
        )}
        {state.isOwner && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`تمسح "${challenge.title}" عند كل المشتركين؟ مفيش رجوع.`)) {
                void run(() => arenaApi.remove(challenge.id)).then(removed => removed && onClosed());
              }
            }}
            className="min-h-[44px] text-sm font-bold text-[#ff917a] underline underline-offset-4 cursor-pointer"
          >
            امسح التحدي للكل
          </button>
        )}
      </div>
    </div>
  );
};
