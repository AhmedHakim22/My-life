import React, { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';

let lastNote = '';

/** Reads the owner's own numbers from the arena. Nothing from MASAAR is sent there. */
async function readNote(): Promise<string> {
  const [{ arenaApi }, { openDays, doneTasks }, { count }] = await Promise.all([
    import('../../arena/api'),
    import('../../arena/TodayScreen'),
    import('../../arena/ui')
  ]);
  const state = await arenaApi.state();
  const mine = state.challenges.filter(c => c.status === 'APPROVED' && openDays(c, state).includes(state.today));
  const left = mine.reduce((sum, c) => sum + c.tasks.length - doneTasks(c, state, state.today).length, 0);
  const waiting = state.challenges.filter(c => c.status === 'PENDING').length;
  return [
    mine.length === 0 ? '' : left === 0 ? 'خلّصت مهام النهارده' : `فاضلك ${count(left, 'مهمة واحدة', 'مهمتين', 'مهام', 'مهمة')}`,
    waiting === 0 ? '' : count(waiting, 'اقتراح مستنيك', 'اقتراحين مستنيينك', 'اقتراحات مستنياك', 'اقتراح مستنيك')
  ]
    .filter(Boolean)
    .join('، ');
}

export const MermahCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const [note, setNote] = useState(lastNote);

  useEffect(() => {
    let active = true;
    readNote()
      .then(text => {
        lastNote = text;
        if (active) setNote(text);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <button type="button" onClick={onOpen} className="arena-panel w-full flex items-center gap-3.5 text-start cursor-pointer">
      <svg viewBox="0 0 100 100" className="w-[34px] h-[34px] shrink-0 overflow-visible text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="14" aria-hidden="true">
        <ellipse cx="62" cy="40" rx="26" ry="16.5" transform="rotate(32 62 40)" />
        <path d="M40 26.2C28 45 22 66 22 93" />
        <path d="M31 28L40 2L58 19z" fill="currentColor" stroke="none" />
      </svg>
      <span className="flex-1 min-w-0">
        <span className="block text-base font-bold">مِرماح</span>
        <span className="block text-sm text-[var(--muted)]">{note || 'التحديات مع أصحابك'}</span>
      </span>
      <ChevronLeft className="w-5 h-5 shrink-0" aria-hidden="true" />
    </button>
  );
};
