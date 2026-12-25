import React, { useState } from 'react';
import { Award, Bell, ChevronLeft, Cloud, Search, type LucideIcon } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { matches, SECTION_GROUPS } from './sections';

interface Row {
  label: string;
  icon: LucideIcon;
  also?: string;
  note?: string;
  open: () => void;
}

export const SectionsHub: React.FC = () => {
  const { setActiveTab, setNotifModalOpen, setSyncModalOpen, rankProgress, syncStatus } = useAppStore();
  const [query, setQuery] = useState('');

  const go = (tab: Parameters<typeof setActiveTab>[0]) => () => {
    setActiveTab(tab);
    window.scrollTo({ top: 0 });
  };
  const groups: { title: string; rows: Row[] }[] = [
    ...SECTION_GROUPS.map(g => ({ title: g.title, rows: g.items.map(({ tab, ...s }) => ({ ...s, open: go(tab) })) })),
    {
      title: 'الحساب',
      rows: [
        { label: 'رتبتك', icon: Award, also: 'نقاط نقط مستوى', note: `${rankProgress.totalXP} نقطة`, open: go('ANALYTICS') },
        { label: 'التنبيهات', icon: Bell, also: 'إشعارات صوت', open: () => setNotifModalOpen(true) },
        {
          label: 'المزامنة والنسخ الاحتياطي',
          icon: Cloud,
          also: 'سحابة خروج حساب باكاب',
          note: syncStatus.isConnected && syncStatus.tablesFound ? 'شغّالة' : 'على الجهاز بس',
          open: () => setSyncModalOpen(true)
        }
      ]
    }
  ];
  const found = groups.map(g => ({ ...g, rows: g.rows.filter(r => matches(query, r.label, r.also, g.title)) })).filter(g => g.rows.length > 0);

  return (
    <div className="pt-6 space-y-5 max-w-xl mx-auto">
      <header className="space-y-3.5">
        <h1 className="arena-title text-[28px]">كل أقسامك</h1>
        <label className="min-h-[52px] px-4 rounded-[18px] bg-[var(--panel)] flex items-center gap-3 text-[var(--muted)] focus-within:outline-3 focus-within:outline-[var(--text)]">
          <Search className="w-[22px] h-[22px] shrink-0" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && query.trim()) found[0]?.rows[0].open();
            }}
            aria-label="دوّر على أي قسم"
            placeholder="دوّر على أي قسم"
            className="flex-1 min-w-0 min-h-[48px] bg-transparent !outline-none text-base text-[var(--text)] placeholder:text-[var(--muted)]"
          />
        </label>
      </header>

      {found.map(group => (
        <section key={group.title} className="space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--muted)]">{group.title}</h2>
          <div className="rounded-[22px] bg-[var(--panel)] overflow-hidden divide-y divide-[var(--line)]">
            {group.rows.map(({ label, icon: Icon, note, open }) => (
              <button key={label} type="button" onClick={open} className="w-full min-h-[58px] px-4 py-2 flex items-center gap-3.5 text-start cursor-pointer">
                <Icon className="w-6 h-6 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span className="flex-1 min-w-0 text-base font-semibold">{label}</span>
                {note && <span className="text-sm text-[var(--muted)]">{note}</span>}
                <ChevronLeft className="w-[18px] h-[18px] shrink-0 text-[var(--muted)]" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ))}
      {found.length === 0 && <p role="status" className="py-8 text-center text-base text-[var(--muted)]">مفيش قسم بالاسم ده. جرّب كلمة تانية.</p>}
    </div>
  );
};
