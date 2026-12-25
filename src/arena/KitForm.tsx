import React, { useState } from 'react';
import type { ArenaRules, KitInput } from './api';
import { IconPicker } from './ChallengeForm';
import { addDays } from './compliance';
import { KIT_ROLE } from './KitScreen';
import { KIT_PRESETS } from './presets';
import { TIERS } from './tiers';
import { count, Field, WorshipToggle } from './ui';

/** Owner only: a جولة, a شوط and a رحلة that start together. */
export const KitForm: React.FC<{ today: string; rules: ArenaRules; busy: boolean; onSubmit: (input: KitInput) => void }> = ({ today, rules, busy, onSubmit }) => {
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('📚');
  const [startDate, setStartDate] = useState(today);
  const [isWorship, setIsWorship] = useState(false);
  const [parts, setParts] = useState([{ days: 7, task: '' }, { days: 21, task: '' }, { days: 60, task: '' }]);
  const change = (i: number, next: Partial<(typeof parts)[number]>) => setParts(parts.map((p, n) => (n === i ? { ...p, ...next } : p)));

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSubmit({ title, icon, startDate, isWorship, parts: parts.map(p => ({ days: p.days, tasks: [p.task] })) });
      }}
      className="space-y-5"
    >
      <div className="space-y-2">
        <p className="text-sm font-bold">ابدأ من طقم جاهز، أو اكتب بتاعك</p>
        <div className="grid grid-cols-3 gap-2">
          {KIT_PRESETS.map(preset => (
            <button
              key={preset.title}
              type="button"
              onClick={() => {
                setTitle(preset.title);
                setIcon(preset.icon);
                setIsWorship(false);
                setParts(preset.parts);
              }}
              className="arena-btn arena-btn-line !px-2 !text-[15px]"
            >
              {preset.title}
            </button>
          ))}
        </div>
      </div>
      <Field label="اسم الطقم">
        <input required maxLength={40} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلًا: مذاكرة" className="arena-input" />
      </Field>
      <Field label="يبدأ يوم">
        <input type="date" required min={today} max={addDays(today, 30)} value={startDate} onChange={e => setStartDate(e.target.value)} className="arena-input" />
      </Field>
      {TIERS.map((tier, i) => (
        <section key={tier.id} className="arena-panel space-y-3">
          <h2 className="flex items-baseline justify-between">
            <span className="font-bold">{tier.name}</span>
            <span className="text-sm text-[var(--muted)]">{KIT_ROLE[tier.id]}</span>
          </h2>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2">
            <Field label="كام يوم؟">
              <input type="number" inputMode="numeric" required min={tier.min} max={tier.max} value={parts[i].days || ''} onChange={e => change(i, { days: Number(e.target.value) })} className="arena-input" />
            </Field>
            <Field label="المهمة كل يوم">
              <input required maxLength={80} value={parts[i].task} onChange={e => change(i, { task: e.target.value })} className="arena-input" />
            </Field>
          </div>
        </section>
      ))}
      <IconPicker picked={icon} onPick={setIcon} />
      <WorshipToggle checked={isWorship} onChange={setIsWorship} />
      <p className="text-sm text-[var(--muted)]">
        اللي ياخد الطقم كله هيبقى عنده 3 مهام في اليوم، وأقصى حاجة مسموحة {count(TIERS.reduce((sum, t) => sum + rules[t.id].slots * rules[t.id].tasks, 0), 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')}.
      </p>
      <button type="submit" disabled={busy} className="arena-btn arena-btn-main w-full">نزّل الطقم</button>
    </form>
  );
};
