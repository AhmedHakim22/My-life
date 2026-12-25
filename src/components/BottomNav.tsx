import React from 'react';
import { GraduationCap, Sun, Target, UserRound, type LucideIcon } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { menuItemFor, type MenuItem } from './sections';

const ITEMS: { id: MenuItem; label: string; icon: LucideIcon }[] = [
  { id: 'TODAY', label: 'اليوم', icon: Sun },
  { id: 'GOALS', label: 'الخطة', icon: Target },
  { id: 'UNIVERSITY', label: 'الدراسة', icon: GraduationCap },
  { id: 'SECTIONS', label: 'أنا', icon: UserRound }
];

export const BottomNav: React.FC = () => {
  const activeTab = useAppStore(s => s.activeTab);
  const setActiveTab = useAppStore(s => s.setActiveTab);
  const active = menuItemFor(activeTab);

  return (
    <div className="lg:hidden">
      <nav aria-label="القائمة" className="arena look-sky arena-nav arena-nav-page">
        {ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? 'page' : undefined}
            onClick={() => {
              setActiveTab(id);
              window.scrollTo({ top: 0 });
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-1 text-[13px] cursor-pointer ${
              active === id ? 'font-bold text-[var(--accent)]' : 'font-medium text-[var(--muted)]'
            }`}
          >
            <Icon className="w-6 h-6" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};
