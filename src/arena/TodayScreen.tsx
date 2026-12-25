import React, { useState } from 'react';
import { KeyRound, Plus, Share2, X, Zap } from 'lucide-react';
import { fireConfettiSuccess } from '../lib/confetti';
import { arenaApi, type ArenaChallenge, type ArenaState } from './api';
import { groupOf, isFullDay, myUpcoming } from './tiers';
import { LAW } from './Friends';
import { addDays, challengePhase, dayState, isDayOpen, soonest, weekStart, type RingDay } from './compliance';
import { Runner } from './Runner';
import { AdhkarBanner } from './AdhkarBanner';
import { useHijri } from './hijri';
import { shortName } from './names';
import { countedTasks } from './outbox';
import { count, describeTiming, PrivateHeading, startsIn, TaskButton, type ArenaContext } from './ui';

const OWN_TASKS_A_DAY = 3;

/** The days a person can still log in this challenge: today, and yesterday until noon. */
export function openDays(challenge: ArenaChallenge, state: ArenaState): string[] {
  const me = challenge.participants.find(p => p.userId === state.me);
  if (!me || me.waiting) return [];
  return [state.today, addDays(state.today, -1)].filter(d => isDayOpen(d, state) && dayState(d, challenge, me, state) !== 'OUTSIDE');
}

export const doneTasks = (challenge: ArenaChallenge, state: ArenaState, day: string): string[] =>
  challenge.participants.find(p => p.userId === state.me)?.recentTasks?.[day] ?? [];

export function toggleTask(challenge: ArenaChallenge, state: ArenaState, day: string, taskId: string, tick: ArenaContext['tick']): void {
  const before = doneTasks(challenge, state, day);
  const done = !before.includes(taskId);
  const left = countedTasks(challenge).filter(t => !before.includes(t.id));
  void tick({ challenge: challenge.id, day, task: taskId, done }).then(kept => {
    if (kept && done && left.length === 1 && left[0].id === taskId) fireConfettiSuccess();
  });
}

/** The day's tasks to tick: first the ones that count, then the private ones. */
export const ChallengeTasks: React.FC<Pick<ArenaContext, 'state' | 'tick'> & { challenge: ArenaChallenge; day: string; points?: boolean }> = ({ challenge, state, day, tick, points = false }) => {
  const done = doneTasks(challenge, state, day);
  const row = (task: ArenaChallenge['tasks'][number]) => {
    const ticked = done.includes(task.id);
    return (
      <TaskButton key={task.id} title={task.title} done={ticked} onToggle={() => toggleTask(challenge, state, day, task.id, tick)}>
        {points && !task.private && <span dir="ltr" className={`text-sm font-bold ${ticked ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>+10</span>}
      </TaskButton>
    );
  };
  const hidden = challenge.tasks.filter(t => t.private);
  return (
    <>
      {countedTasks(challenge).map(row)}
      {hidden.length > 0 && <div className="pt-2"><PrivateHeading /></div>}
      {hidden.map(row)}
    </>
  );
};

/** This week from Saturday: a dash fills when at least one challenge's day is finished. */
export function myWeek(state: ArenaState): RingDay[] {
  const finished = new Set(state.challenges.flatMap(c => c.participants.find(p => p.userId === state.me)?.completedDays ?? []));
  const saturday = weekStart(state.today);
  return Array.from({ length: 7 }, (_, i) => (finished.has(addDays(saturday, i)) ? 'd' : 'f'));
}

const longDate = (day: string): string =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

export const TodayScreen: React.FC<ArenaContext & { onOpen: (id: string) => void; onChoose: () => void; onProtect: () => void; onInvite: () => void; onInviteTo: (challenge: ArenaChallenge) => void }> = ({ state, busy, run, tick, onOpen, onChoose, onProtect, onInvite, onInviteTo }) => {
  const [showYesterday, setShowYesterday] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');

  const yesterday = addDays(state.today, -1);
  const published = state.challenges.filter(c => c.status === 'APPROVED');
  const canLogYesterday = published.some(c => openDays(c, state).includes(yesterday));
  const day = showYesterday && canLogYesterday ? yesterday : state.today;
  const isToday = day === state.today;
  const active = published.filter(c => openDays(c, state).includes(day)).sort((a, b) => a.durationDays - b.durationDays);
  const own = isToday ? state.ownTasks : [];
  const waiting = published.filter(c => challengePhase(c, state) !== 'ENDED' && c.participants.some(p => p.userId === state.me && p.waiting));
  // A friend is already in a challenge you have not entered.
  const calling = soonest(published.filter(c => c.friendsIn.some(id => state.people[id]) && challengePhase(c, state) !== 'ENDED' && !c.participants.some(p => p.userId === state.me)), state.today);
  const caller = calling && shortName(state.people[calling.friendsIn.find(id => state.people[id])!].name);
  // You are in, and it has not begun.
  const [next] = myUpcoming(state);
  const withYou = next ? groupOf(next, state) : [];
  const company = withYou.length === 1 ? `، ومعاك ${shortName(state.people[withYou[0].userId].name)}` : withYou.length > 1 ? `، ومعاك ${count(withYou.length, '', 'اتنين', 'أشخاص', 'شخص')}` : '';
  // Nothing to do today, because the challenges you chose wait for a friend.
  const alone = !state.started || (active.length === 0 && waiting.length > 0);

  const total = active.reduce((sum, c) => sum + countedTasks(c).length, 0) + own.length;
  const done = active.reduce((sum, c) => sum + countedTasks(c).filter(t => doneTasks(c, state, day).includes(t.id)).length, 0) + own.filter(t => t.done).length;
  const left = total - done;
  const fullDay = left === 0 && isFullDay(day, state);
  const me = state.people[state.me];
  const hijri = useHijri(state.today);
  const fans = [...new Set(published.flatMap(c => c.cheersToday.filter(x => x.to === state.me).map(x => state.people[x.from])))].filter(Boolean).map(p => shortName(p.name));

  return (
    <>
      <header className="flex items-center gap-2.5">
        <Runner avatar={me.avatar} days={me.days} size={52} ring={myWeek(state)} />
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold leading-snug break-words">أهلًا يا {shortName(me.name)}</h1>
          <p className="mt-1 min-h-10 text-[13px] leading-5 text-[var(--muted)]">
            <span className="block min-h-5">{hijri && <>{hijri.replace(/ (?=\d{4}$)/, '\u00a0')}{'\u00a0'}هـ</>}</span>
            <span className="block">{longDate(state.today)}</span>
          </p>
        </div>
        <p className="shrink-0 h-10 px-3 rounded-full bg-[var(--panel)] flex items-center gap-1.5 text-[15px] font-bold">
          <Zap className="w-[18px] h-[18px] text-[var(--accent)] fill-current" aria-hidden="true" />
          {state.points} نقطة
        </p>
      </header>

      <AdhkarBanner today={state.today} />

      <section className="arena-hero" aria-label="يومك">
        <p className="arena-title text-[32px]">
          {alone ? (state.started ? 'مستنيين الفارس التاني' : 'مين هيبقى قدامك؟') : total === 0 ? (next ? `البداية ${startsIn(next, state)}` : calling ? 'صاحبك مستنيك' : 'ابدأ أول تحدي') : left === 0 ? (fullDay ? 'يوم كامل!' : 'خلّصت يومك') : `فاضلك ${count(left, 'مهمة بس', 'مهمتين', 'مهام', 'مهمة')}`}
        </p>
        <p className="text-[15px] font-medium leading-relaxed">
          {alone
            ? state.started ? `"${waiting[0].title}" هيبدأ أول ما واحد من أصحابك يدخله.` : `${LAW} ابعت لينكك لصاحبك، وأول ما يدخل معاك نفس التحدي هتبدأوا سوا.`
            : total === 0
            ? next ? `إنت في "${next.title}"${company}. مهامه هتظهرلك هنا أول ما يبدأ.` : calling ? `${caller} في تحدي "${calling.title}". ${calling.startDate > state.today ? `هيبدأ ${startsIn(calling, state)}، ادخلوه سوا من دلوقتي.` : 'ادخلوه سوا، وابدأوا من النهارده.'}` : 'اختار تحدي يعجبك، ومهامه هتظهرلك هنا كل يوم.'
            : left === 0
              ? fullDay ? 'خلّصت جولة وشوط ورحلة في يوم واحد.' : isToday ? 'برافو. أشوفك بكرة.' : 'كده امبارح اتحسب.'
              : 'خلّص مهام أي تحدي كلها، وخد 20 نقطة زيادة.'}
        </p>
        {total > 0 && !alone && (
          <div className="mt-4 flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="مهام خلصت">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={`flex-1 h-2.5 rounded-full bg-[var(--on)] transition-opacity ${i < done ? '' : 'opacity-20'}`} />
            ))}
          </div>
        )}
        {alone && (
          <button type="button" onClick={() => (waiting.length > 0 ? onInviteTo(waiting[0]) : onInvite())} className="arena-btn w-full mt-4 bg-[var(--on)] text-[var(--accent)]">
            <Share2 className="w-5 h-5" aria-hidden="true" />
            <span>{waiting.length > 0 ? 'ابعته لصاحبك' : 'اعزم صاحبك'}</span>
          </button>
        )}
        {total === 0 && !alone && (
          <button type="button" onClick={() => (next ?? calling ? onOpen((next ?? calling)!.id) : onChoose())} className="arena-btn w-full mt-4 bg-[var(--on)] text-[var(--accent)]">{next ?? calling ? 'شوف التحدي' : 'اختار تحدي'}</button>
        )}
      </section>

      {fans.length > 0 && (
        <p className="arena-panel text-[15px] font-medium">
          {fans.slice(0, 3).join('، ')}
          {fans.length > 3 && ` و${fans.length - 3} كمان`} {fans.length === 1 ? 'بعتلك تشجيع' : 'بعتولك تشجيع'} النهارده
        </p>
      )}

      {canLogYesterday && (
        <div className="grid grid-cols-2 gap-1 p-1 rounded-[18px] bg-[var(--panel)]">
          {[false, true].map(past => (
            <button
              key={String(past)}
              type="button"
              aria-pressed={past === !isToday}
              onClick={() => setShowYesterday(past)}
              className={`min-h-[46px] rounded-[14px] text-[15px] font-bold cursor-pointer ${past === !isToday ? 'bg-[var(--accent)] text-[var(--on)]' : 'text-[var(--muted)]'}`}
            >
              {past ? 'امبارح، لحد الظهر' : 'النهارده'}
            </button>
          ))}
        </div>
      )}

      {!state.started && waiting.length === 0 && (
        <button type="button" onClick={onChoose} className="arena-btn arena-btn-line w-full">اختار تحديكم لحد ما ييجي</button>
      )}

      {!state.hasRecovery && !state.isOwner && (
        <button type="button" onClick={onProtect} className="arena-btn arena-btn-line w-full !justify-start text-start !text-[15px]">
          <KeyRound className="w-5 h-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span>اعمل كود يرجّع حسابك لو نسيت كلمة السر</span>
        </button>
      )}

      {waiting.length > 0 && isToday && (
        <section className="space-y-2">
          <h2 className="font-bold">مستنيين صاحبك</h2>
          {waiting.map(c => (
            <div key={c.id} className="arena-panel !py-2 flex items-center gap-2">
              <button type="button" onClick={() => onOpen(c.id)} className="flex-1 min-w-0 min-h-[48px] text-start font-semibold break-words cursor-pointer">{c.title}</button>
              <button type="button" onClick={() => onInviteTo(c)} aria-label={`ابعت ${c.title} لصاحبك`} className="w-11 h-11 shrink-0 grid place-items-center text-[var(--accent)] cursor-pointer"><Share2 className="w-5 h-5" /></button>
            </div>
          ))}
        </section>
      )}

      {active.map(challenge => (
        <section key={challenge.id} className="space-y-2">
          <button type="button" onClick={() => onOpen(challenge.id)} className="w-full min-h-[44px] flex items-center justify-between gap-3 text-start cursor-pointer">
            <span className="min-w-0 break-words font-bold">{challenge.title}</span>
            <span className="shrink-0 max-w-[45%] text-end text-sm text-[var(--muted)]">{describeTiming(challenge, state)}</span>
          </button>
          <ChallengeTasks challenge={challenge} state={state} day={day} tick={tick} points />
        </section>
      ))}

      {isToday && (
        <section className="space-y-2">
          <div className="min-h-[32px] flex items-center justify-between gap-3">
            <h2 className="font-bold">مهامي الخاصة</h2>
            <span className="text-sm text-[var(--muted)]">محدش يشوفها غيرك</span>
          </div>
          {!state.started && <p className="text-sm text-[var(--muted)]">النقاط بتبدأ مع أول صاحب ليك هنا.</p>}
          {own.map(task => (
            <div key={task.id} className="flex items-center gap-1">
              <TaskButton
                title={task.title}
                done={task.done}
                onToggle={() => void tick({ challenge: null, day, task: task.id, done: !task.done })}
              >
                {task.earns && <span dir="ltr" className={`text-sm font-bold ${task.done ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>+10</span>}
              </TaskButton>
              <button
                type="button"
                aria-label={`شيل ${task.title}`}
                disabled={busy}
                onClick={() => void run(() => arenaApi.removeOwnTask(task.id))}
                className="w-11 h-11 shrink-0 grid place-items-center text-[var(--muted)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          ))}
          {adding ? (
            <form
              onSubmit={e => {
                e.preventDefault();
                void run(() => arenaApi.addOwnTask(title)).then(added => {
                  if (!added) return;
                  setTitle('');
                  setAdding(false);
                });
              }}
              className="flex gap-2"
            >
              <input autoFocus required maxLength={80} aria-label="المهمة الجديدة" value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلًا: أراجع محاضرة" className="arena-input" />
              <button type="submit" disabled={busy} className="arena-btn arena-btn-main shrink-0">زوّد</button>
            </form>
          ) : (
            own.length < OWN_TASKS_A_DAY && (
              <button type="button" onClick={() => setAdding(true)} className="arena-btn w-full border-[1.5px] border-dashed border-[var(--miss)] text-[var(--muted)]">
                <Plus className="w-5 h-5" />
                <span>زوّد مهمة ليك</span>
              </button>
            )
          )}
        </section>
      )}
    </>
  );
};
