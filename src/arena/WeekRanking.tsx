import React from 'react';
import type { ArenaState } from './api';
import { shortName } from './names';
import { Runner } from './Runner';
import { count, countPoints } from './ui';

const NEIGHBOURS = 2;
const PODIUM_HEIGHT = [128, 100, 84];

/** Everyone who earned something this week, best first. Equal points share a place. */
export function weekStandings(state: Pick<ArenaState, 'people'>): { id: string; points: number; rank: number }[] {
  const rows = Object.entries(state.people)
    .filter(([, person]) => person.week > 0)
    .map(([id, person]) => ({ id, points: person.week, name: person.name }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'ar') || a.id.localeCompare(b.id));
  return rows.map(({ id, points }) => ({ id, points, rank: rows.findIndex(r => r.points === points) + 1 }));
}

/** Daily tasks and challenges together, from Saturday to Friday, so every week is a new chance. */
export const WeekRanking: React.FC<{ state: ArenaState }> = ({ state }) => {
  const rows = weekStandings(state);
  const showsPodium = rows.length >= 3;
  const start = showsPodium ? 3 : 0;
  const mineAt = rows.findIndex(r => r.id === state.me);
  const mine = Math.max(mineAt, start);
  const near = rows.filter((_, i) => i >= start && Math.abs(i - mine) <= NEIGHBOURS);
  const hidden = rows.length - near.length - start;
  const nameOf = (id: string) => (id === state.me ? 'إنت' : shortName(state.people[id].name));

  return (
    <>
      <p className="arena-panel text-[15px] leading-relaxed">
        نقاط مهامك اليومية وتحدياتك مع بعض.
        <span className="mt-1 block text-[var(--muted)]">بيبدأ من جديد كل سبت، والعبادة مش بتدخل فيه.</span>
      </p>
      {mineAt < 0 && <p className="arena-panel text-center">خلّص أول مهمة الأسبوع ده، واسمك هيظهر هنا.</p>}

      {showsPodium && (
        <ol aria-label="أول 3" className="flex items-end gap-2">
          {[1, 0, 2].map((i, order) => {
            const { id, points, rank } = rows[i];
            return (
              <li key={id} className="flex-1 min-w-0 flex flex-col items-center" style={{ order }}>
                <Runner avatar={state.people[id].avatar} days={state.people[id].days} size={rank === 1 ? 92 : 72} />
                <p className="mt-2 mb-2.5 max-w-full break-words text-center text-[15px] font-bold">{nameOf(id)}</p>
                <div
                  className={`w-full rounded-t-[20px] flex flex-col items-center justify-center ${rank === 1 ? 'bg-[var(--accent)] text-[var(--on)]' : 'bg-[var(--raise)]'}`}
                  style={{ height: PODIUM_HEIGHT[rank - 1] }}
                >
                  <span className="arena-title text-[28px]">{points}</span>
                  <span className="text-[13px] font-medium">المركز {rank}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {near.length > 0 && (
        <ol aria-label="الناس القريبة منك" className="space-y-2">
          {near.map(({ id, points, rank }) => (
            <li key={id} className={`flex items-center gap-3 p-3 rounded-[20px] border-[1.5px] ${id === state.me ? 'bg-[var(--raise)] border-[var(--accent)]' : 'bg-[var(--panel)] border-transparent'}`}>
              <span className="min-w-[20px] text-lg font-extrabold text-center">{rank}</span>
              <Runner avatar={state.people[id].avatar} days={state.people[id].days} size={48} />
              <p className="flex-1 min-w-0 text-[15px] font-bold break-words">{nameOf(id)}</p>
              <span className="shrink-0 text-[15px] font-bold">{countPoints(points)}</span>
            </li>
          ))}
        </ol>
      )}
      {hidden > 0 && <p className="text-center text-sm text-[var(--muted)]">ومعاكم {count(hidden, 'واحد كمان', 'اتنين كمان', 'كمان', 'كمان')}</p>}
    </>
  );
};
