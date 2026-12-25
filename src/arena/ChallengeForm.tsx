import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { ArenaRules, ChallengeInput } from './api';
import { addDays } from './compliance';
import { PRESETS, type ArenaPreset } from './presets';
import { tierOf, TIERS } from './tiers';
import { count, Field, ShareToggle, WorshipToggle } from './ui';

export const ICONS = ['🔥', '📚', '📖', '🏃', '💪', '🌅', '🌙', '🎯'];

export const IconPicker: React.FC<{ picked: string; onPick: (icon: string) => void }> = ({ picked, onPick }) => (
  <fieldset>
    <legend className="text-sm font-bold mb-1.5">الرمز</legend>
    <div className="grid grid-cols-4 gap-2">
      {[...new Set([...ICONS, picked])].map(option => (
        <button
          key={option}
          type="button"
          aria-label={`رمز ${option}`}
          aria-pressed={picked === option}
          onClick={() => onPick(option)}
          className={`min-h-[52px] rounded-[16px] text-2xl cursor-pointer border-2 bg-[var(--panel)] ${picked === option ? 'border-[var(--accent)]' : 'border-transparent'}`}
        >
          {option}
        </button>
      ))}
    </div>
  </fieldset>
);

type Mode = 'POST' | 'PROPOSE' | 'EDIT_PROPOSAL' | 'EDIT_PUBLISHED';
const SUBMIT: Record<Mode, string> = { POST: 'نزّل التحدي', PROPOSE: 'ابعت الاقتراح', EDIT_PROPOSAL: 'احفظ التعديل', EDIT_PUBLISHED: 'احفظ التعديل' };

/** Posts, proposes or edits a challenge. A published one keeps its length and number of tasks. */
export const ChallengeForm: React.FC<{
  mode: Mode;
  today: string;
  busy: boolean;
  rules: ArenaRules;
  initial?: ChallengeInput;
  onSubmit: (input: ChallengeInput) => void;
}> = ({ mode, today, busy, rules, initial, onSubmit }) => {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? ICONS[0]);
  const [days, setDays] = useState(initial?.days ?? 7);
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [tasks, setTasks] = useState(initial?.tasks ?? ['']);
  const [share, setShare] = useState(false);
  const [isWorship, setIsWorship] = useState(initial?.isWorship ?? false);

  const isPublished = mode === 'EDIT_PUBLISHED';
  const started = isPublished && initial!.startDate <= today;
  const tier = tierOf(days);
  const maxTasks = isPublished ? tasks.length : rules[tier.id].tasks;

  const usePreset = (preset: ArenaPreset) => {
    setTitle(preset.title);
    setIcon(preset.icon);
    setDays(preset.days);
    setTasks(preset.tasks.slice(0, rules[tierOf(preset.days).id].tasks));
    setIsWorship(preset.isWorship ?? false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ title, icon, startDate, days, tasks: isPublished ? tasks : tasks.filter(t => t.trim()), share: share && !isWorship, isWorship });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {isPublished ? (
        <p className="arena-panel text-[15px] leading-relaxed">التحدي نزل للناس، فمدته وعدد مهامه ثابتين. تقدر تغيّر الكلام{started ? '.' : ' ويوم البداية.'}</p>
      ) : (
        <>
          <div role="group" aria-label="مدة التحدي" className="grid grid-cols-3 gap-2">
            {TIERS.map(t => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tier.id === t.id}
                onClick={() => tier.id !== t.id && setDays({ SHORT: 7, MEDIUM: 21, LONG: 60 }[t.id])}
                className={`min-h-[64px] rounded-[18px] bg-[var(--panel)] border-2 cursor-pointer ${tier.id === t.id ? 'border-[var(--accent)]' : 'border-transparent'}`}
              >
                <span className="block font-bold">{t.name}</span>
                <span className="block text-[13px] text-[var(--muted)]">{t.range}</span>
              </button>
            ))}
          </div>
          {mode !== 'EDIT_PROPOSAL' && (
            <div className="space-y-2">
              <p className="text-sm font-bold">ابدأ من تحدي جاهز، أو اكتب بتاعك</p>
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.filter(p => tierOf(p.days).id === tier.id).map(preset => (
                  <button key={preset.title} type="button" onClick={() => usePreset(preset)} className="arena-btn arena-btn-line !px-3 !text-[15px] leading-snug">
                    {preset.title}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <Field label="اسم التحدي">
        <input required maxLength={60} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلًا: 14 يوم مذاكرة" className="arena-input" />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-bold mb-1.5">المطلوب كل يوم، لحد {count(maxTasks, 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')}</legend>
        {tasks.map((task, i) => (
          <div key={i} className="flex gap-2">
            <input
              required={i === 0 || isPublished}
              maxLength={80}
              aria-label={`المهمة ${i + 1}`}
              value={task}
              onChange={e => setTasks(tasks.map((t, n) => (n === i ? e.target.value : t)))}
              placeholder={i === 0 ? 'مثلًا: ساعة مذاكرة من غير موبايل' : 'مهمة تانية'}
              className="arena-input"
            />
            {tasks.length > 1 && !isPublished && (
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
        {tasks.length < maxTasks && (
          <button type="button" onClick={() => setTasks([...tasks, ''])} className="arena-btn arena-btn-line">
            <Plus className="w-5 h-5" />
            <span>زوّد مهمة</span>
          </button>
        )}
        {tasks.length > maxTasks && (
          <p role="alert" className="text-sm font-bold text-[var(--danger)]">
            {tier.name} بتاخد {count(maxTasks, 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')} بس في اليوم. شيل الزيادة.
          </p>
        )}
      </fieldset>

      <div className="grid grid-cols-[2fr_3fr] gap-3">
        <Field label="كام يوم؟">
          <input
            type="number"
            inputMode="numeric"
            required
            disabled={isPublished}
            min={1}
            max={90}
            value={days || ''}
            onChange={e => setDays(Number(e.target.value))}
            className="arena-input disabled:opacity-60"
          />
        </Field>
        <Field label="يبدأ يوم">
          <input
            type="date"
            required
            disabled={started}
            min={started ? undefined : today}
            max={started ? undefined : addDays(isPublished ? initial!.startDate : today, 30)}
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            className="arena-input disabled:opacity-60"
          />
        </Field>
      </div>

      <IconPicker picked={icon} onPick={setIcon} />
      {!isPublished && <WorshipToggle checked={isWorship} onChange={setIsWorship} />}
      {mode === 'PROPOSE' && (
        <p className="text-sm text-[var(--muted)]">اقتراحك بيروح لصاحب الساحة، ولما يوافق بينزل للكل. لو وافق بعد يوم البداية، التحدي بيبدأ من يوم الموافقة.</p>
      )}
      {mode === 'POST' && !isWorship && <ShareToggle checked={share} onChange={setShare} />}

      <button type="submit" disabled={busy || tasks.length > maxTasks} className="arena-btn arena-btn-main w-full">{SUBMIT[mode]}</button>
    </form>
  );
};
