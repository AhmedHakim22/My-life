import React from 'react';
import { Check } from 'lucide-react';
import type { ArenaChallenge, ArenaState } from './api';
import { challengePhase, daysBetween } from './compliance';
import { AVATARS, avatarLabel, Runner } from './Runner';

/** Runs an action, refreshes the arena and reports whether it worked. `preview` shows the result at once. */
export type RunAction = (action: () => Promise<unknown>, preview?: (state: ArenaState) => ArenaState) => Promise<boolean>;

export interface ArenaContext {
  state: ArenaState;
  busy: boolean;
  run: RunAction;
}

/** Arabic counting: one, two, 3 to 10, then the singular again. */
export const count = (n: number, one: string, two: string, few: string, many: string): string =>
  n === 1 ? one : n === 2 ? two : `${n} ${n >= 3 && n <= 10 ? few : many}`;
export const countDays = (n: number): string => (n === 0 ? '0' : count(n, 'يوم', 'يومين', 'أيام', 'يوم'));

export function describeTiming(challenge: ArenaChallenge, state: ArenaState): string {
  const { startDate, durationDays } = challenge;
  switch (challengePhase(challenge, state)) {
    case 'UPCOMING': {
      const wait = daysBetween(state.today, startDate);
      return `${countDays(durationDays)}، يبدأ ${wait === 1 ? 'بكرة' : `بعد ${countDays(wait)}`}`;
    }
    case 'ENDED':
      return `خلص، كان ${countDays(durationDays)}`;
    default:
      return `اليوم ${Math.min(durationDays, daysBetween(startDate, state.today) + 1)} من ${durationDays}`;
  }
}

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-semibold">{label}</span>
    {children}
  </label>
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
    <p className="!mt-2 text-sm text-[var(--muted)]">اسم مستعار كفاية، مش لازم اسمك الحقيقي.</p>
    <fieldset>
      <legend className="text-sm font-semibold mb-2">رمزك</legend>
      <div className="grid grid-cols-4 gap-2">
        {AVATARS.map(option => (
          <button
            key={option}
            type="button"
            aria-label={`رمز ${avatarLabel(option)}`}
            aria-pressed={avatar === option}
            onClick={() => onAvatar(option)}
            className={`min-h-[68px] rounded-[20px] grid place-items-center cursor-pointer border-2 bg-[var(--raise)] ${
              avatar === option ? 'border-[var(--accent)]' : 'border-transparent'
            }`}
          >
            <Runner avatar={option} size={48} />
          </button>
        ))}
      </div>
    </fieldset>
  </>
);

export const ShareToggle: React.FC<{ checked: boolean; onChange: (share: boolean) => void; disabled?: boolean }> = ({
  checked,
  onChange,
  disabled
}) => (
  <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="arena-check" />
    <span className="text-sm leading-relaxed">ورّيهم أنهي مهام خلصتها. لو مقفولة، هيشوفوا إنك خلّصت يومك بس.</span>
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
