import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { ALL_CHALLENGE_PRESETS } from '../engines/challengesPresets';
import { COLORS, type ChallengeColor, type ChallengeInput } from './api';
import { addDays } from './compliance';
import { Field, ShareToggle } from './ui';

const MAX_TASKS = 7;
const ICONS = ['🔥', '📚', '📖', '🏃', '💪', '🌅', '💧', '🎯'];
const COLOR_NAMES: Record<ChallengeColor, string> = { sun: 'شمسي', coral: 'مرجاني', mint: 'نعناعي', sky: 'سماوي', violet: 'بنفسجي' };

export const ChallengeForm: React.FC<{
  today: string;
  busy: boolean;
  /** Everyone except the owner sends a proposal that waits for approval. */
  isProposal: boolean;
  onSubmit: (input: ChallengeInput) => void;
}> = ({ today, busy, isProposal, onSubmit }) => {
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState(ICONS[0]);
  const [color, setColor] = useState<ChallengeColor>('sun');
  const [days, setDays] = useState(14);
  const [startDate, setStartDate] = useState(today);
  const [tasks, setTasks] = useState(['']);
  const [share, setShare] = useState(false);

  const usePreset = (preset: (typeof ALL_CHALLENGE_PRESETS)[number]) => {
    setTitle(preset.title.slice(0, 60));
    setDays(preset.durationDays);
    setTasks(preset.tasks.slice(0, MAX_TASKS).map(t => t.title));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ title, icon, color, startDate, days, tasks: tasks.filter(t => t.trim()), share });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Field label="اسم التحدي">
        <input required maxLength={60} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلًا: 14 يوم مذاكرة" className="arena-input" />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-bold text-white mb-1.5">المطلوب كل يوم</legend>
        {tasks.map((task, i) => (
          <div key={i} className="flex gap-2">
            <input
              required={i === 0}
              maxLength={80}
              aria-label={`المهمة ${i + 1}`}
              value={task}
              onChange={e => setTasks(tasks.map((t, n) => (n === i ? e.target.value : t)))}
              placeholder={i === 0 ? 'مثلًا: ساعة مذاكرة من غير موبايل' : 'مهمة تانية'}
              className="arena-input"
            />
            {tasks.length > 1 && (
              <button
                type="button"
                aria-label={`شيل المهمة ${i + 1}`}
                onClick={() => setTasks(tasks.filter((_, n) => n !== i))}
                className="w-12 shrink-0 flex items-center justify-center text-[var(--muted)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        ))}
        {tasks.length < MAX_TASKS && (
          <button type="button" onClick={() => setTasks([...tasks, ''])} className="arena-btn arena-btn-line">
            <Plus className="w-5 h-5" />
            <span>زوّد مهمة</span>
          </button>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label="كام يوم؟">
          <input
            type="number"
            inputMode="numeric"
            required
            min={3}
            max={90}
            value={days || ''}
            onChange={e => setDays(Number(e.target.value))}
            className="arena-input"
          />
        </Field>
        <Field label="يبدأ يوم">
          <input
            type="date"
            required
            min={today}
            max={addDays(today, 30)}
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            className="arena-input"
          />
        </Field>
      </div>

      <fieldset>
        <legend className="text-sm font-bold text-white mb-1.5">لون التحدي ورمزه</legend>
        <div className="grid grid-cols-5 gap-2 mb-2">
          {COLORS.map(option => (
            <button
              key={option}
              type="button"
              aria-label={COLOR_NAMES[option]}
              aria-pressed={color === option}
              onClick={() => setColor(option)}
              className={`arena-${option} min-h-[48px] rounded-2xl bg-[var(--tile)] text-2xl cursor-pointer ${
                color === option ? 'outline-[3px] outline-offset-2 outline-white outline' : ''
              }`}
            >
              {color === option && icon}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-8 gap-1">
          {ICONS.map(option => (
            <button
              key={option}
              type="button"
              aria-label={`رمز ${option}`}
              aria-pressed={icon === option}
              onClick={() => setIcon(option)}
              className={`min-h-[44px] rounded-xl text-xl cursor-pointer ${icon === option ? 'bg-white' : ''}`}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>

      {isProposal ? (
        <p className="text-sm text-[var(--muted)]">اقتراحك بيروح لصاحب الساحة، ولما يوافق بينزل للكل. لو وافق بعد يوم البداية، التحدي بيبدأ من يوم الموافقة.</p>
      ) : (
        <ShareToggle checked={share} onChange={setShare} />
      )}

      <button type="submit" disabled={busy} className="arena-btn arena-btn-light w-full">
        {isProposal ? 'ابعت الاقتراح' : 'نزّل التحدي'}
      </button>

      <div className="space-y-2 pt-4 border-t border-[var(--line)]">
        <p className="text-sm text-[var(--muted)]">أو املأ الخانات من تحدي جاهز:</p>
        <div className="grid grid-cols-3 gap-2">
          {ALL_CHALLENGE_PRESETS.map(preset => (
            <button key={preset.id} type="button" onClick={() => usePreset(preset)} className="arena-btn arena-btn-line px-2">
              {preset.durationDays} يوم
            </button>
          ))}
        </div>
      </div>
    </form>
  );
};
