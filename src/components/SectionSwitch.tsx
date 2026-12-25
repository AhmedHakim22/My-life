import React from 'react';
import { useAppStore } from '../stores/appStore';
import { SECTION_GROUPS } from './sections';

/** On phones and tablets, moves between the pages that share one bottom menu item. */
export const SectionSwitch: React.FC = () => {
  const activeTab = useAppStore(s => s.activeTab);
  const setActiveTab = useAppStore(s => s.setActiveTab);
  const group = SECTION_GROUPS.slice(0, 2).find(g => g.items.some(s => s.tab === activeTab));
  if (!group) return null;

  return (
    <div className="lg:hidden pt-3">
      <div role="group" aria-label={group.title} className="arena look-sky rounded-[20px] p-1 flex gap-1 !bg-[var(--panel)]">
        {group.items.map(({ tab, label }) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === activeTab}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 min-h-[44px] rounded-2xl text-[15px] font-bold cursor-pointer ${
              tab === activeTab ? 'bg-[var(--accent)] text-[var(--on)]' : 'text-[var(--muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
};
