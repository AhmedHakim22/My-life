import { BookMarked, BookOpen, Briefcase, CalendarDays, Dumbbell, Flag, GraduationCap, Moon, Play, Target, type LucideIcon } from 'lucide-react';
import type { ActiveTab } from '../stores/appStore';

export interface Section {
  tab: ActiveTab;
  label: string;
  icon: LucideIcon;
  /** Other words someone may search for. */
  also?: string;
}

export const SECTION_GROUPS: { title: string; items: Section[] }[] = [
  {
    title: 'الخطة',
    items: [
      { tab: 'GOALS', label: 'الأهداف', icon: Target, also: 'هدف خطة شهر سنة' },
      { tab: 'SCHEDULE', label: 'الجدول الأسبوعي', icon: CalendarDays, also: 'أسبوع مواعيد مخطط' }
    ]
  },
  {
    title: 'الدراسة',
    items: [
      { tab: 'UNIVERSITY', label: 'الجامعة', icon: GraduationCap, also: 'محاضرات مواد كويز امتحان واجب تكليف' },
      { tab: 'LEARNING', label: 'التعلم', icon: Play, also: 'كورسات مهارات' },
      { tab: 'BOOKS', label: 'المكتبة', icon: BookOpen, also: 'كتب قراءة' }
    ]
  },
  {
    title: 'أنا',
    items: [
      { tab: 'FAITH', label: 'العبادات', icon: Moon, also: 'صلاة قرآن ورد قيام نيات أذان' },
      { tab: 'FITNESS', label: 'الرياضة', icon: Dumbbell, also: 'جيم حركة مشي صحة تمرين' },
      { tab: 'JOURNAL', label: 'اليوميات', icon: BookMarked, also: 'تأمل كتابة مذكرات' },
      { tab: 'FALCON', label: 'الشغل', icon: Briefcase, also: 'عمل مشاريع فالكون' },
      { tab: 'CHALLENGES', label: 'مِرماح', icon: Flag, also: 'مرماح تحديات تحدي' }
    ]
  }
];

/** The bottom menu item a page belongs to. */
export type MenuItem = 'TODAY' | 'GOALS' | 'UNIVERSITY' | 'SECTIONS';

export function menuItemFor(tab: ActiveTab): MenuItem {
  if (tab === 'TODAY') return 'TODAY';
  if (SECTION_GROUPS[0].items.some(s => s.tab === tab)) return 'GOALS';
  if (SECTION_GROUPS[1].items.some(s => s.tab === tab)) return 'UNIVERSITY';
  return 'SECTIONS';
}

/** Arabic is typed with or without hamza and marks, so both sides are compared without them. */
const plain = (text: string): string =>
  text
    .replace(/[\u064b-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();

export function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const target = plain(texts.filter(Boolean).join(' '));
  return words.every(w => target.includes(w));
}
