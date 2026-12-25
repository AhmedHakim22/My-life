import React, { useState } from 'react';
import { ArrowRight, Check, ChevronLeft, Share2, ShieldCheck } from 'lucide-react';
import { arenaApi, type ArenaChallenge } from './api';
import { JoinButton } from './ChallengesScreen';
import { addDays, challengePhase, measure, standings } from './compliance';
import { FaceToFace } from './Friends';
import { Runner } from './Runner';
import { doneTasks, openDays, toggleTask } from './TodayScreen';
import { daysToOpenNext, stationsOf } from './tiers';
import { countDays, describeTiming, ShareToggle, TaskButton, WORSHIP_NOTE, type ArenaContext } from './ui';

export const ChallengeScreen: React.FC<ArenaContext & {
  challenge: ArenaChallenge;
  onBack: () => void;
  onShare: () => void;
  onRanking: () => void;
  onEdit: () => void;
  onSeries: () => void;
  onKit: () => void;
}> = ({ challenge, state, busy, run, tick, onBack, onShare, onRanking, onEdit, onSeries, onKit }) => {
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const entry = challenge.participants.find(p => p.userId === state.me);
  // Everything about your days waits until the challenge opens for you.
  const me = entry?.waiting ? undefined : entry;
  const phase = challengePhase(challenge, state);
  const days = openDays(challenge, state);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : days[0];
  const all = me && measure(challenge, me, state, 'ALL');
  const restLeft = me && !measure(challenge, me, state, 'WEEK').ring.some(d => d !== 'd' && d !== 'f');
  const stations = me && phase !== 'UPCOMING' ? stationsOf(challenge, me.completedDays, state) : [];
  const hasRest = challenge.durationDays > 7;
  const myRank = me && !challenge.isWorship && standings(challenge, state, phase === 'ENDED' ? 'ALL' : 'WEEK').find(s => s.participant === me)?.rank;

  return (
    <>
      <div className="flex justify-between">
        <button type="button" onClick={onBack} aria-label="ارجع" className="arena-round"><ArrowRight className="w-6 h-6" /></button>
        {phase !== 'ENDED' && (
          <button type="button" onClick={onShare} aria-label="اعزم حد على التحدي" className="arena-round"><Share2 className="w-5 h-5" /></button>
        )}
      </div>

      <header className="flex flex-col items-center text-center">
        {all ? <Runner avatar={state.people[state.me].avatar} size={196} ring={all.ring} /> : <span className="text-7xl" aria-hidden="true">{challenge.icon}</span>}
        <h1 className="arena-title mt-4 text-[28px] break-words max-w-full">{challenge.title}</h1>
        <p className="text-[15px] text-[var(--muted)] text-balance">
          {describeTiming(challenge, state)}
        </p>
      </header>

      {phase !== 'ENDED' && <FaceToFace state={state} challenge={challenge} onInvite={onShare} />}

      {all && phase !== 'UPCOMING' && (
        <dl className="grid grid-cols-2 gap-2.5">
          <div className="arena-panel flex flex-col-reverse justify-end">
            <dt className="text-sm text-[var(--muted)]">نسبة التزامك</dt>
            <dd className="arena-title text-[28px]">{all.percent === null ? '–' : `${all.percent}%`}</dd>
          </div>
          <div className="arena-panel flex flex-col-reverse justify-end">
            <dt className="text-sm text-[var(--muted)]">أطول فترة ورا بعض</dt>
            <dd className="arena-title text-[28px]">{countDays(all.longest)}</dd>
          </div>
        </dl>
      )}

      {stations.length > 0 && (
        <section className="arena-panel space-y-3">
          <h2 className="font-bold">محطاتك</h2>
          <ol className="space-y-3">
            {stations.map((s, i) => (
              <li key={i} className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`w-10 h-10 shrink-0 rounded-full grid place-items-center font-extrabold ${s.state === 'DONE' ? 'bg-[var(--accent)] text-[var(--on)]' : s.state === 'NOW' ? 'border-[3px] border-[var(--accent)]' : 'bg-[var(--raise)] text-[var(--muted)]'}`}
                >
                  {s.state === 'DONE' ? <Check className="w-5 h-5 stroke-[3]" /> : i + 1}
                </span>
                <span className="flex-1 text-[15px]">
                  {s.state === 'NEXT' ? `${countDays(s.days)}، لسه جاية` : `${s.done} من ${s.days}`}
                  {s.state === 'DONE' && '، وخدت شارتها'}
                  {s.state === 'NOW' && `، فاضل ${countDays(daysToOpenNext(s.days) - s.done)} على الشارة`}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {me && phase === 'RUNNING' && hasRest && (
        <section className="arena-panel flex items-start gap-3.5">
          <ShieldCheck className={`w-7 h-7 shrink-0 ${restLeft ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`} aria-hidden="true" />
          <div>
            <h2 className="font-bold">{restLeft ? 'معاك يوم راحة الأسبوع ده' : 'خدت يوم الراحة الأسبوع ده'}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
              {restLeft ? 'لو فاتك يوم، مش هيأثر على أطول فترة ليك. ولو رجعت اليوم اللي بعده، ليك 15 نقطة.' : 'كمّل باقي الأيام، ويوم راحة جديد هيجيلك يوم السبت.'}
            </p>
          </div>
        </section>
      )}

      {me && day ? (
        <section className="space-y-2">
          <div className="flex items-center gap-5">
            {days.map(d => (
              <button
                key={d}
                type="button"
                disabled={days.length === 1}
                aria-pressed={d === day}
                onClick={() => setPickedDay(d)}
                className={`min-h-[44px] font-bold ${d === day ? '' : 'text-[var(--muted)] underline underline-offset-8'} ${days.length > 1 ? 'cursor-pointer' : ''}`}
              >
                {d === state.today ? 'مهام النهارده' : d === addDays(state.today, -1) && 'امبارح، لحد الظهر'}
              </button>
            ))}
          </div>
          {challenge.tasks.map(task => (
            <TaskButton
              key={task.id}
              title={task.title}
              done={doneTasks(challenge, state, day).includes(task.id)}
              onToggle={() => toggleTask(challenge, state, day, task.id, tick)}
            />
          ))}
        </section>
      ) : (
        <section className="arena-panel space-y-3">
          <h2 className="font-bold">المطلوب كل يوم</h2>
          <ul className="space-y-1.5 list-disc ps-5 break-words">
            {challenge.tasks.map(t => <li key={t.id}>{t.title}</li>)}
          </ul>
        </section>
      )}

      {!entry && phase !== 'ENDED' && (
        <section className="space-y-4">
          <JoinButton state={state} busy={busy} run={run} tick={tick} challenge={challenge} />
        </section>
      )}

      {challenge.isWorship && <p className="arena-panel text-[15px] leading-relaxed">{WORSHIP_NOTE}</p>}
      {challenge.seriesId && (
        <button type="button" onClick={onSeries} className="arena-btn arena-btn-line w-full">شوف باقي المحطات</button>
      )}

      {challenge.kitId && (
        <button type="button" onClick={onKit} className="arena-btn arena-btn-line w-full">شوف باقي الطقم</button>
      )}

      {me && !challenge.isWorship && phase !== 'UPCOMING' && (
        <button type="button" onClick={onRanking} className="arena-btn arena-btn-main w-full !min-h-[68px] !justify-between text-start">
          <span>{myRank ? `مركزك ${myRank} ${phase === 'ENDED' ? 'في الآخر' : 'الأسبوع ده'}` : 'شوف الترتيب'}</span>
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>
      )}

      {me && !challenge.isWorship && phase !== 'ENDED' && (
        <div className="arena-panel">
          <ShareToggle checked={me.sharesDetails} disabled={busy} onChange={next => void run(() => arenaApi.join(challenge.id, next))} />
        </div>
      )}
      <div className="flex flex-wrap gap-x-6">
        {entry && phase !== 'ENDED' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm('تخرج من التحدي؟ لو رجعت، أيامك اللي فاتت هتفضل محسوبة.')) {
                void run(() => arenaApi.leave(challenge.id)).then(left => left && onBack());
              }
            }}
            className="min-h-[44px] text-sm font-bold text-[var(--muted)] underline underline-offset-4 cursor-pointer"
          >
            اخرج من التحدي
          </button>
        )}
        {state.isOwner && phase !== 'ENDED' && (
          <button type="button" onClick={onEdit} className="min-h-[44px] text-sm font-bold underline underline-offset-4 cursor-pointer">عدّل التحدي</button>
        )}
        {state.isOwner && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`تمسح "${challenge.title}" عند كل المشتركين؟ مفيش رجوع، بس نقاطهم هتفضل.`)) {
                void run(() => arenaApi.remove(challenge.id)).then(removed => removed && onBack());
              }
            }}
            className="min-h-[44px] text-sm font-bold text-[var(--danger)] underline underline-offset-4 cursor-pointer"
          >
            امسح التحدي للكل
          </button>
        )}
      </div>
    </>
  );
};
