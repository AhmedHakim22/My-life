import React from 'react';
import type { ArenaChallenge, ArenaState } from './api';
import { challengePhase, daysBetween } from './compliance';

export const AVATARS = ['🦁', '🦅', '🐺', '🐯', '🦊', '🐼', '🐬', '🚀', '⚡', '🌙'];

/** A random start, so people who skip this choice do not all look the same on the track. */
export const randomAvatar = (): string => AVATARS[Math.floor(Math.random() * AVATARS.length)];

/** Runs an action, refreshes the arena and reports whether it worked. */
export type RunAction = (action: () => Promise<unknown>) => Promise<boolean>;

export interface ArenaContext {
  state: ArenaState;
  busy: boolean;
  run: RunAction;
}

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-bold text-white">{label}</span>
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
    <fieldset>
      <legend className="text-sm font-bold text-white mb-1.5">رمزك في المضمار</legend>
      <div className="grid grid-cols-5 gap-2">
        {AVATARS.map(option => (
          <button
            key={option}
            type="button"
            aria-label={`رمز ${option}`}
            aria-pressed={avatar === option}
            onClick={() => onAvatar(option)}
            className={`min-h-[52px] rounded-2xl text-2xl cursor-pointer ${
              avatar === option ? 'bg-white' : 'bg-[#0f1830] border border-[var(--line)]'
            }`}
          >
            {option}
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
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={e => onChange(e.target.checked)}
      className="mt-0.5 w-6 h-6 shrink-0 [color-scheme:light] accent-[#111a30]"
    />
    <span className="text-sm leading-relaxed">
      ورّيهم أنهي مهام خلصتها. لو مقفولة، هيشوفوا إنك خلّصت يومك بس.
    </span>
  </label>
);

const RUNNERS_SHOWN = 8;

/** Everyone stands at the number of days they finished. The dark mark shows today's pace. */
export const Track: React.FC<{ challenge: ArenaChallenge; state: ArenaState }> = ({ challenge, state }) => {
  const total = challenge.durationDays;
  const at = (days: number) => `calc(${Math.min(1, Math.max(0, days / total))} * (100% - 36px))`;
  const elapsed = daysBetween(challenge.startDate, state.today) + (challengePhase(challenge, state) === 'ENDED' ? 0 : 1);

  const byProgress = [...challenge.participants].sort((a, b) => b.completedDays.length - a.completedDays.length);
  const me = byProgress.find(p => p.userId === state.me);
  const others = byProgress.filter(p => p !== me).slice(0, RUNNERS_SHOWN - 1);
  const stacked = new Map<number, number>();

  return (
    <div
      className="arena-track"
      role="img"
      aria-label={byProgress.map(p => `${state.people[p.userId]?.name}: ${p.completedDays.length} من ${total} يوم`).join('، ')}
    >
      <span className="arena-lane" />
      {elapsed > 0 && <span className="arena-pace" style={{ right: at(elapsed) }} />}
      {[...(me ? [me] : []), ...others].map(p => {
        const days = p.completedDays.length;
        const level = stacked.get(days) ?? 0;
        stacked.set(days, level + 1);
        return (
          <span
            key={p.userId}
            className={`arena-runner ${p === me ? 'arena-runner-me' : ''}`}
            // People on the same step stack upwards, so nobody looks further ahead than they are.
            style={{ right: at(days), translate: `0 ${Math.min(level, 3) * -13}px` }}
          >
            {state.people[p.userId]?.avatar}
          </span>
        );
      })}
    </div>
  );
};
