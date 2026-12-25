import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { SeriesInput } from './api';
import { IconPicker } from './ChallengeForm';
import { addDays } from './compliance';
import { SERIES_PRESETS, type SeriesPreset } from './presets';
import { shortDate, tierOf } from './tiers';
import { countDays, Field, WorshipToggle } from './ui';

const MAX_STEPS = 5;

/** The day a ready series must begin, so that its last step falls on its own date. */
const startOf = (preset: SeriesPreset, today: string): string | null => {
  if (!preset.lastStepOn) return today;
  const before = preset.steps.slice(0, -1).reduce((sum, s) => sum + s.days, 0);
  const start = addDays(preset.lastStepOn, -before);
  return start >= today && start <= addDays(today, 30) ? start : null;
};

/** Owner only: steps that follow each other, with one task each. */
export const SeriesForm: React.FC<{ today: string; busy: boolean; onSubmit: (input: SeriesInput) => void }> = ({ today, busy, onSubmit }) => {
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('🌙');
  const [startDate, setStartDate] = useState(today);
  const [isWorship, setIsWorship] = useState(false);
  const [steps, setSteps] = useState([{ days: 7, task: '' }, { days: 21, task: '' }]);
  const change = (i: number, next: Partial<(typeof steps)[number]>) => setSteps(steps.map((s, n) => (n === i ? { ...s, ...next } : s)));
  const starts = steps.map((_, i) => addDays(startDate || today, steps.slice(0, i).reduce((sum, s) => sum + s.days, 0)));

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSubmit({ title, icon, startDate, isWorship, steps: steps.map(s => ({ days: s.days, tasks: [s.task] })) });
      }}
      className="space-y-5"
    >
      <div className="space-y-2">
        <p className="text-sm font-bold">ابدأ من سلسلة جاهزة، أو اكتب بتاعتك</p>
        <div className="grid gap-2">
          {SERIES_PRESETS.map(preset => {
            const start = startOf(preset, today);
            return start && (
              <button
                key={preset.title}
                type="button"
                onClick={() => {
                  setTitle(preset.title);
                  setIcon(preset.icon);
                  setIsWorship(preset.isWorship);
                  setSteps(preset.steps);
                  setStartDate(start);
                }}
                className="arena-btn arena-btn-line"
              >
                {preset.title}
              </button>
            );
          })}
        </div>
      </div>
      <Field label="اسم السلسلة">
        <input required maxLength={40} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلًا: الاستعداد لرمضان" className="arena-input" />
      </Field>
      <Field label="أول محطة تبدأ يوم">
        <input type="date" required min={today} max={addDays(today, 30)} value={startDate} onChange={e => setStartDate(e.target.value)} className="arena-input" />
      </Field>
      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={i} className="arena-panel space-y-3">
            <div className="flex items-center justify-between gap-3 min-h-[44px]">
              <div>
                <h2 className="font-bold">المحطة {i + 1}، {tierOf(step.days).name}</h2>
                <p className="text-sm text-[var(--muted)]">{shortDate(starts[i])} لـ{shortDate(addDays(starts[i], Math.max(step.days, 1) - 1))}</p>
              </div>
              {steps.length > 2 && (
                <button type="button" aria-label={`شيل المحطة ${i + 1}`} onClick={() => setSteps(steps.filter((_, n) => n !== i))} className="w-11 h-11 grid place-items-center text-[var(--muted)] cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-[5.5rem_1fr] gap-2">
              <Field label="كام يوم؟">
                <input type="number" inputMode="numeric" required min={1} max={90} value={step.days || ''} onChange={e => change(i, { days: Number(e.target.value) })} className="arena-input" />
              </Field>
              <Field label="المهمة كل يوم">
                <input required maxLength={80} value={step.task} onChange={e => change(i, { task: e.target.value })} className="arena-input" />
              </Field>
            </div>
          </li>
        ))}
      </ol>
      {steps.length < MAX_STEPS && (
        <button type="button" onClick={() => setSteps([...steps, { days: 30, task: '' }])} className="arena-btn arena-btn-line w-full">
          <Plus className="w-5 h-5" />
          <span>زوّد محطة</span>
        </button>
      )}
      <IconPicker picked={icon} onPick={setIcon} />
      <WorshipToggle checked={isWorship} onChange={setIsWorship} />
      <p className="text-sm leading-relaxed text-[var(--muted)]">
        السلسلة كلها {countDays(steps.reduce((sum, s) => sum + s.days, 0))}. المحطة بتفتح بدري للي خلّص اللي قبلها، وبتفتح للكل يوم بدايتها. ولو الموعد اتغيّر، زي رؤية رمضان، تقدر تعدّل يوم أي محطة لسه مابدأتش.
      </p>
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">نزّل السلسلة</button>
    </form>
  );
};
