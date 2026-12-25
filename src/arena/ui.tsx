import React, { useState } from 'react';
import { Check, Lock } from 'lucide-react';
import type { ArenaChallenge, ArenaState } from './api';
import { challengePhase, daysBetween, lastDay } from './compliance';
import type { Tick } from './outbox';
import { CHARACTERS } from './characters';
import { Runner } from './Runner';

/** Runs an action, refreshes the arena and reports whether it worked. `preview` shows the result at once. */
export type RunAction = (action: () => Promise<unknown>, preview?: (state: ArenaState) => ArenaState) => Promise<boolean>;

/** What the name means, for people who never heard it. */
export const NAME_STORY = 'المِرماح لعبة خيل من صعيد مصر: فارس قدام فارس، والناس حواليهم بتشجّع. هنا الفارس إنت، والسباق هو يومك.';

export interface ArenaContext {
  state: ArenaState;
  busy: boolean;
  run: RunAction;
  /** Shows a tick at once and keeps it on the phone until the server has it. false when it was refused. */
  tick: (tick: Omit<Tick, 'id' | 'user'>) => Promise<boolean>;
}

/** Arabic counting: one, two, 3 to 10, then the singular again. */
export const count = (n: number, one: string, two: string, few: string, many: string): string =>
  n === 1 ? one : n === 2 ? two : `${n} ${n >= 3 && n <= 10 ? few : many}`;
export const countDays = (n: number): string => (n === 0 ? '0' : count(n, 'يوم', 'يومين', 'أيام', 'يوم'));

export const countPoints = (n: number): string => count(n, 'نقطة', 'نقطتين', 'نقاط', 'نقطة');

/** «بكرة» or «بعد 8 أيام». */
export function startsIn(challenge: ArenaChallenge, state: ArenaState): string {
  const wait = daysBetween(state.today, challenge.startDate);
  return wait === 1 ? 'بكرة' : `بعد ${countDays(wait)}`;
}

export function describeTiming(challenge: ArenaChallenge, state: ArenaState): string {
  const { startDate, durationDays } = challenge;
  switch (challengePhase(challenge, state)) {
    case 'UPCOMING':
      return `${countDays(durationDays)}، يبدأ ${startsIn(challenge, state)}`;
    case 'ENDED':
      return `خلص، كان ${countDays(durationDays)}`;
    default: {
      const left = daysBetween(state.today, lastDay(challenge)) + 1;
      if (left < 1) return 'خلص امبارح';
      const leftText = left === 1 ? 'آخر يوم' : `فاضل ${countDays(left)}`;
      const me = challenge.participants.find(p => p.userId === state.me);
      if (me?.waiting) return `مستني صاحبك، ${leftText}`;
      if (!me) return `شغّال دلوقتي، ${leftText}`;
      // Someone who came late counts from their own first day.
      if (me.joinedOn === state.today && startDate < state.today) return `بدأت النهارده، ${leftText}`;
      if (me.joinedOn > startDate) return `يومك ${daysBetween(me.joinedOn, state.today) + 1}، ${leftText}`;
      return `اليوم ${durationDays - left + 1} من ${durationDays}`;
    }
  }
}

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-semibold">{label}</span>
    {children}
  </label>
);

const GROUPS = [
  { id: 'PEOPLE', label: 'ناس' },
  { id: 'ANIMALS', label: 'حيوانات' }
] as const;

const CharacterPicker: React.FC<{ picked: string; onPick: (id: string) => void }> = ({ picked, onPick }) => {
  const [group, setGroup] = useState(CHARACTERS.find(c => c.id === picked)?.group ?? 'PEOPLE');
  return (
    <fieldset>
      <legend className="text-sm font-semibold">شخصيتك</legend>
      <p className="mt-1 mb-2.5 text-sm text-[var(--muted)]">دي اللي هتظهر للناس بدل صورتك.</p>
      <div className="grid grid-cols-2 gap-1 p-1 mb-2.5 rounded-[18px] bg-[var(--raise)]">
        {GROUPS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={group === id}
            onClick={() => setGroup(id)}
            className={`min-h-[44px] rounded-[14px] text-[15px] font-semibold cursor-pointer ${group === id ? 'bg-[var(--accent)] text-[var(--on)]' : 'text-[var(--muted)]'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1">
        {CHARACTERS.filter(c => c.group === group).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-pressed={picked === id}
            onClick={() => onPick(id)}
            className={`aspect-square min-h-[44px] rounded-full grid place-items-center cursor-pointer border-[3px] ${picked === id ? 'border-[var(--accent)]' : 'border-transparent'}`}
          >
            <Runner avatar={id} size={44} />
          </button>
        ))}
      </div>
    </fieldset>
  );
};

/** The letter meem with an ear: a horse's head and neck. */
export const Logo: React.FC<{ size: number }> = ({ size }) => (
  <svg viewBox="0 0 100 100" width={size} height={size} className="shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="14" aria-hidden="true">
    <ellipse cx="62" cy="40" rx="26" ry="16.5" transform="rotate(32 62 40)" />
    <path d="M40 26.2C28 45 22 66 22 93" />
    <path d="M31 28L40 2L58 19z" fill="currentColor" stroke="none" />
  </svg>
);

export const ProfileFields: React.FC<{
  name: string;
  avatar: string;
  onName: (name: string) => void;
  onAvatar: (avatar: string) => void;
}> = ({ name, avatar, onName, onAvatar }) => (
  <>
    <Field label="اسمك اللي الناس هتشوفه">
      <input required maxLength={24} autoComplete="nickname" value={name} onChange={e => onName(e.target.value)} className="arena-input" />
    </Field>
    <p className="!mt-2 text-sm text-[var(--muted)]">أي اسم يعجبك، بس من غير رقم تليفون.</p>
    <CharacterPicker picked={avatar} onPick={onAvatar} />
  </>
);

export const WORSHIP_NOTE = 'ده تحدي عبادة، فمفيش ترتيب، ومحدش بيشوف خلّصت إيه. بيظهر بس عدد اللي معاك.';

export const PrivateHeading: React.FC = () => (
  <p className="flex items-center gap-2 text-sm text-[var(--muted)]">
    <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
    ليك إنت بس، ومن غير نقاط
  </p>
);

/** What a challenge asks for each day, then its private things. */
export const TaskList: React.FC<{ challenge: ArenaChallenge }> = ({ challenge }) => {
  const list = (items: ArenaChallenge['tasks']) => (
    <ul className="space-y-1.5 list-disc ps-5 break-words">
      {items.map(t => <li key={t.id}>{t.title}</li>)}
    </ul>
  );
  const hidden = challenge.tasks.filter(t => t.private);
  return (
    <div className="space-y-3">
      {list(challenge.tasks.filter(t => !t.private))}
      {hidden.length > 0 && <PrivateHeading />}
      {hidden.length > 0 && list(hidden)}
    </div>
  );
};

export const CreditLine: React.FC<{ challenge: ArenaChallenge }> = ({ challenge: { credit } }) =>
  credit && (
    <p className="text-sm text-[var(--muted)]">
      الفكرة من{' '}
      {credit.url ? (
        <a href={credit.url} target="_blank" rel="noopener noreferrer" className="inline-block py-1 font-semibold text-[var(--text)] underline underline-offset-4">{credit.name}</a>
      ) : credit.name}
    </p>
  );

export const WorshipToggle: React.FC<{ checked: boolean; onChange: (isWorship: boolean) => void }> = ({ checked, onChange }) => (
  <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="arena-check" />
    <span className="text-sm leading-relaxed">ده تحدي عبادة: من غير ترتيب، وكل واحد بيشوف نفسه بس.</span>
  </label>
);

export const ShareToggle: React.FC<{ checked: boolean; onChange: (share: boolean) => void; disabled?: boolean }> = ({
  checked,
  onChange,
  disabled
}) => (
  <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="arena-check" />
    <span>
      <span className="block font-bold">خلّي الناس تشوف مهامي</span>
      <span className="block text-sm text-[var(--muted)]">{checked ? 'بيشوفوا كل مهمة خلّصتها.' : 'دلوقتي بيشوفوا إنك خلّصت يومك، من غير تفاصيل.'}</span>
    </span>
  </label>
);

export const TaskButton: React.FC<{ title: string; done: boolean; onToggle: () => void; children?: React.ReactNode }> = ({
  title,
  done,
  onToggle,
  children
}) => (
  <button type="button" role="checkbox" aria-checked={done} onClick={onToggle} className={`arena-task ${done ? 'bg-[var(--raise)]' : 'bg-[var(--panel)]'}`}>
    <span className={`w-7 h-7 shrink-0 rounded-full border-2 grid place-items-center text-[var(--on)] ${done ? 'bg-[var(--accent)] border-[var(--accent)]' : 'border-[var(--miss)]'}`}>
      {done && <Check className="w-[18px] h-[18px] stroke-[3]" />}
    </span>
    <span className="flex-1 min-w-0 break-words">{title}</span>
    {children}
  </button>
);
