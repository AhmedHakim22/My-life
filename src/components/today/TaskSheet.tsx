import React from 'react';
import { useAppStore } from '../../stores/appStore';
import { addDaysToDateString, getCairoDateString, getCairoTomorrowDateString } from '../../lib/dateUtils';
import { minutesLabel } from '../../engines/dayPlan';
import type { Task } from '../../types';
import { Sheet } from './Sheet';

const Choice: React.FC<{ title: string; note: string; danger?: boolean; onPick: () => void }> = ({ title, note, danger, onPick }) => (
  <button type="button" onClick={onPick} className="w-full min-h-[60px] px-4 py-2.5 rounded-[18px] bg-[var(--raise)] text-start cursor-pointer">
    <span className={`block text-base font-semibold ${danger ? 'text-[var(--danger)]' : ''}`}>{title}</span>
    <span className="block text-sm text-[var(--muted)]">{note}</span>
  </button>
);

/** What to do with a task other than finishing it. After three postponements it says so and suggests splitting. */
export const TaskSheet: React.FC<{ task: Task; onClose: () => void }> = ({ task, onClose }) => {
  const { addTask, deleteTask, postponeTask, showToast } = useAppStore();
  const today = getCairoDateString();
  const half = Math.max(15, Math.round(task.estimatedMinutes / 2));
  const isOpen = task.status !== 'DONE';
  const isStuck = isOpen && task.postponementCount >= 2;

  const act = (action: () => Promise<void>) => () => {
    onClose();
    void action();
  };
  const split = async () => {
    await addTask(`[1/2] ${task.title}`, task.priority, half, today, task.goalId, task.skillId, task.studySessionId);
    await addTask(`[2/2] ${task.title}`, task.priority, half, getCairoTomorrowDateString(), task.goalId, task.skillId, task.studySessionId);
    await deleteTask(task.id);
    showToast('اتقسمت: نص النهارده ونص بكرة');
  };

  return (
    <Sheet title={isStuck ? 'اتأجلت كذا مرة' : 'المهمة دي'} onClose={onClose}>
      <p className="text-base">
        {task.title}
        {isStuck && <span className="block text-sm text-[var(--muted)]">يمكن تكون كبيرة أو وقتها مش مناسب. اختار اللي يريّحك.</span>}
      </p>
      <div className="space-y-2">
        {isOpen && <Choice title="قسّمها نصين" note={`${minutesLabel(half)} النهارده، وزيهم بكرة`} onPick={act(split)} />}
        {isOpen && !task.isLocked && (
          <>
            <Choice title="أجّلها لبكرة" note="هتلاقيها في يومك بكرة" onPick={act(() => postponeTask(task.id))} />
            <Choice
              title="أجّلها أسبوع"
              note="هترجعلك بعد 7 أيام"
              onPick={act(() => postponeTask(task.id, 'تأجيل أسبوع', addDaysToDateString(today, 7)))}
            />
          </>
        )}
        <Choice title="امسحها" note="مش هتخسر أي نقاط" danger onPick={act(() => deleteTask(task.id))} />
      </div>
    </Sheet>
  );
};
