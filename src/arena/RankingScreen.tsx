import React, { useState } from 'react';
import { PartyPopper } from 'lucide-react';
import { arenaApi, type ArenaChallenge } from './api';
import { challengePhase, standings, type Period, type Standing } from './compliance';
import { Runner } from './Runner';
import { shortName } from './names';
import { myUpcoming } from './tiers';
import { count, countDays, startsIn, type ArenaContext } from './ui';
import { WeekRanking } from './WeekRanking';

/** The first three, then only the people around you, so nobody is shown up for being last. */
const NEIGHBOURS = 2;
const PODIUM_HEIGHT = [128, 100, 84];

const Tabs = <T extends string>({ options, value, onPick }: { options: readonly (readonly [T, string])[]; value: T; onPick: (id: T) => void }) => (
  <div className="grid grid-cols-2 gap-1 p-1 rounded-[18px] bg-[var(--panel)]">
    {options.map(([id, label]) => (
      <button
        key={id}
        type="button"
        aria-pressed={value === id}
        onClick={() => onPick(id)}
        className={`min-h-[46px] rounded-[14px] text-[15px] font-bold cursor-pointer ${value === id ? 'bg-[var(--accent)] text-[var(--on)]' : 'text-[var(--muted)]'}`}
      >
        {label}
      </button>
    ))}
  </div>
);

type RankingProps = ArenaContext & {
  challenges: ArenaChallenge[];
  challenge: ArenaChallenge | undefined;
  onPick: (id: string) => void;
  onChoose: () => void;
};

/** Two rankings: one challenge at a time, and the whole week for everyone. */
export const RankingScreen: React.FC<RankingProps> = props => {
  const [view, setView] = useState<'CHALLENGE' | 'WEEK'>('CHALLENGE');
  return (
    <>
      <h1 className="arena-title text-[28px]">الترتيب</h1>
      <Tabs options={[['CHALLENGE', 'التحدي'], ['WEEK', 'الالتزام العام']] as const} value={view} onPick={setView} />
      {view === 'WEEK' ? <WeekRanking state={props.state} /> : <ChallengeRanking {...props} />}
    </>
  );
};

const ChallengeRanking: React.FC<RankingProps> = ({ challenges, challenge, state, busy, run, onPick, onChoose }) => {
  const [wanted, setPeriod] = useState<Period>('WEEK');
  if (!challenge) {
    const next = myUpcoming(state).find(c => !c.isWorship);
    if (next) {
      return (
        <div className="arena-panel text-center">
          <p className="font-bold">{next.title}</p>
          <p className="mt-1 text-[var(--muted)]">يبدأ {startsIn(next, state)}، والترتيب هيظهر هنا معاه.</p>
        </div>
      );
    }
    return (
      <div className="arena-panel space-y-4 text-center">
        <p>ادخل تحدي، وترتيبك هيظهر هنا.</p>
        <button type="button" onClick={onChoose} className="arena-btn arena-btn-main w-full">اختار تحدي</button>
      </div>
    );
  }

  const phase = challengePhase(challenge, state);
  const period: Period = phase === 'ENDED' ? 'ALL' : wanted;
  const rows = standings(challenge, state, period).filter(s => state.people[s.participant.userId]);
  const podium = rows.filter(r => r.rank !== null).slice(0, 3);
  const showsPodium = podium.length === 3;
  const start = showsPodium ? 3 : 0;
  const mine = Math.max(rows.findIndex(r => r.participant.userId === state.me), start);
  const near = rows.filter((_, i) => i >= start && Math.abs(i - mine) <= NEIGHBOURS);
  const hidden = rows.length - near.length - (showsPodium ? 3 : 0);

  const nameOf = (s: Standing) => (s.participant.userId === state.me ? 'إنت' : shortName(state.people[s.participant.userId].name));
  const cheer = (s: Standing) => {
    const to = s.participant.userId;
    if (phase !== 'RUNNING' || to === state.me) return null;
    const cheers = challenge.cheersToday.filter(c => c.to === to);
    const sent = cheers.some(c => c.from === state.me);
    return (
      <button
        type="button"
        disabled={busy || sent}
        aria-label={sent ? `شجّعت ${nameOf(s)} النهارده` : `شجّع ${nameOf(s)}`}
        onClick={() => void run(() => arenaApi.cheer(challenge.id, to))}
        className="min-w-[44px] h-11 flex items-center justify-center gap-1 text-sm font-bold cursor-pointer disabled:cursor-default"
      >
        <PartyPopper className={`w-5 h-5 ${sent ? '' : 'opacity-60'}`} strokeWidth={sent ? 2.8 : 2} />
        {cheers.length > 0 && cheers.length}
      </button>
    );
  };

  return (
    <>
      {challenges.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 [scrollbar-width:none]">
          {challenges.map(c => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === challenge.id}
              onClick={() => onPick(c.id)}
              className={`shrink-0 min-h-[44px] max-w-[70%] px-4 rounded-full text-[15px] font-semibold truncate cursor-pointer border-2 bg-[var(--panel)] ${c.id === challenge.id ? 'border-[var(--accent)]' : 'border-transparent text-[var(--muted)]'}`}
            >
              {c.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[15px] font-bold">{challenge.title}</p>
      )}

      {phase === 'ENDED' ? (
        <p className="font-bold">الترتيب النهائي</p>
      ) : (
        <div className="flex gap-5 border-b border-[var(--line)]">
          {([['WEEK', 'الأسبوع ده'], ['ALL', 'التحدي كله']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={period === id}
              onClick={() => setPeriod(id)}
              className={`min-h-[44px] -mb-px border-b-2 text-[15px] font-bold cursor-pointer ${period === id ? 'border-[var(--accent)]' : 'border-transparent text-[var(--muted)]'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {showsPodium && (
        <ol aria-label="أول 3" className="flex items-end gap-2">
          {[1, 0, 2].map(i => {
            const s = podium[i];
            // People who share a rank stand at the same height.
            const place = s.rank! - 1;
            return (
              <li key={s.participant.userId} className="flex-1 min-w-0 flex flex-col items-center" style={{ order: [1, 0, 2].indexOf(i) }}>
                <Runner avatar={state.people[s.participant.userId].avatar} days={state.people[s.participant.userId].days} size={place === 0 ? 92 : 72} ring={s.ring} />
                <p className="mt-2 mb-2.5 max-w-full break-words text-center text-[15px] font-bold">{nameOf(s)}</p>
                <div
                  className={`w-full rounded-t-[20px] flex flex-col items-center justify-center ${place === 0 ? 'bg-[var(--accent)] text-[var(--on)]' : 'bg-[var(--raise)]'}`}
                  style={{ height: PODIUM_HEIGHT[place] + (phase === 'RUNNING' ? 24 : 0) }}
                >
                  <span className="arena-title text-[28px]">{s.score}</span>
                  <span className="text-[13px] font-medium">المركز {s.rank}</span>
                  {cheer(s)}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <details className="arena-panel">
        <summary className="min-h-[28px] font-bold cursor-pointer">الدرجة بتتحسب إزاي؟</summary>
        <ul className="mt-2.5 space-y-2 text-sm">
          <li className="flex items-center gap-2.5"><span className="w-3.5 h-3.5 rounded-[5px] bg-[var(--accent)]" /><span><b>60</b> على الأيام اللي خلّصتها</span></li>
          <li className="flex items-center gap-2.5"><span className="w-3.5 h-3.5 rounded-[5px] bg-[var(--text)]" /><span><b>40</b> على أطول فترة ورا بعض</span></li>
        </ul>
      </details>

      {near.length > 0 && (
        <ol aria-label="الناس القريبة منك" className="space-y-2">
          {near.map(s => {
            const isMe = s.participant.userId === state.me;
            const shared = !isMe && s.participant.sharesDetails ? s.participant.recentTasks?.[state.today] ?? [] : [];
            return (
              <li key={s.participant.userId} className={`flex items-center gap-3 p-3 rounded-[20px] border-[1.5px] ${isMe ? 'bg-[var(--raise)] border-[var(--accent)]' : 'bg-[var(--panel)] border-transparent'}`}>
                <span className="min-w-[20px] text-lg font-extrabold text-center">{s.rank ?? '–'}</span>
                <Runner avatar={state.people[s.participant.userId].avatar} days={state.people[s.participant.userId].days} size={48} ring={s.ring} />
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-bold break-words">{nameOf(s)}</p>
                  <p className="mt-1 text-[13px] text-[var(--muted)]">
                    {s.percent === null ? 'لسه أول يوم' : `خلّص ${s.percent}% من أيامه، وأطول فترة ${countDays(s.longest)}`}
                  </p>
                  <span className="mt-2 flex gap-0.5 h-2 rounded-full overflow-hidden bg-[var(--line)]">
                    <span className="bg-[var(--accent)]" style={{ width: `${s.commitPart}%` }} />
                    <span className="bg-[var(--text)]" style={{ width: `${s.streakPart}%` }} />
                  </span>
                  {shared.length > 0 && (
                    <p className="mt-1.5 text-[13px] text-[var(--muted)]">النهارده: {challenge.tasks.filter(t => shared.includes(t.id)).map(t => t.title).join('، ')}</p>
                  )}
                </div>
                <div className="shrink-0 min-w-[44px] flex flex-col items-center">
                  <span className="text-[22px] font-extrabold">{s.percent === null ? '–' : s.score}</span>
                  {cheer(s)}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {hidden > 0 && <p className="text-center text-sm text-[var(--muted)]">ومعاكم {count(hidden, 'واحد كمان', 'اتنين كمان', 'كمان', 'كمان')}</p>}
    </>
  );
};
