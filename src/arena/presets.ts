import type { Credit } from './api';

export interface ArenaPreset {
  title: string;
  icon: string;
  days: number;
  tasks: string[];
  isWorship?: boolean;
  /** A whole package, for the owner to post. */
  isRoutine?: boolean;
  privateTasks?: string[];
  credit?: Credit;
}

/** Ready challenges. Shorter ones may ask for more in a day; the longest ask for one small thing. */
export const PRESETS: ArenaPreset[] = [
  { title: 'يوم من غير موبايل', icon: '🎯', days: 1, tasks: ['الموبايل للمكالمات بس'] },
  { title: '3 أيام ترتيب', icon: '🌅', days: 3, tasks: ['ربع ساعة ترتيب لأوضتك'] },
  { title: 'أسبوع من غير سوشيال', icon: '🔥', days: 7, tasks: ['نص ساعة سوشيال بالكتير', 'الموبايل بره الأوضة وقت النوم'] },
  { title: 'أسبوع مذاكرة', icon: '📖', days: 7, tasks: ['ساعة مذاكرة من غير موبايل', 'راجع اللي ذاكرته 10 دقايق'] },
  { title: 'أسبوع الفجر', icon: '🌙', days: 7, tasks: ['صلّي الفجر في وقته'], isWorship: true },
  { title: '14 يوم نوم بدري', icon: '🌙', days: 14, tasks: ['في السرير قبل 12', 'الموبايل بره الأوضة'] },
  { title: '21 يوم كتاب', icon: '📚', days: 21, tasks: ['اقرا 10 صفحات'] },
  { title: '30 يوم مشي', icon: '🏃', days: 30, tasks: ['نص ساعة مشي'] },
  { title: '30 يوم مذاكرة', icon: '📖', days: 30, tasks: ['ساعة مذاكرة من غير موبايل', 'راجع اللي ذاكرته 10 دقايق'] },
  { title: '66 يوم قراءة', icon: '📚', days: 66, tasks: ['اقرا صفحتين قبل النوم'] },
  { title: '60 يوم ورد قرآن', icon: '🌙', days: 60, tasks: ['صفحتين قرآن'], isWorship: true },
  { title: '90 يوم مذاكرة', icon: '📖', days: 90, tasks: ['ساعة مذاكرة من غير موبايل'] },
  // 90 days of 90 minutes. The two acts of worship are private, so nobody competes in them.
  {
    title: 'روتين 90',
    icon: '🔥',
    days: 90,
    isRoutine: true,
    tasks: ['20 دقيقة حركة', '15 دقيقة قراءة', '15 دقيقة تتعلم مهارة', '10 دقايق اهتمام بنفسك', '10 دقايق دش بمية ساقعة'],
    privateTasks: ['10 دقايق قرآن', '10 دقايق للوتر ومراجعة يومك'],
    credit: { name: '«روتين التسعين» لعبدالله العلاوي', url: 'https://www.youtube.com/watch?v=dbtMrsKyFR8' }
  },
  { title: '90 يوم حركة', icon: '💪', days: 90, tasks: ['20 دقيقة حركة'] }
];

export interface SeriesPreset {
  title: string;
  icon: string;
  isWorship: boolean;
  steps: { days: number; task: string }[];
  /** The last step must begin on this day, so the first one is counted back from it. */
  lastStepOn?: string;
}

export const SERIES_PRESETS: SeriesPreset[] = [
  {
    title: 'الاستعداد لرمضان',
    icon: '🌙',
    isWorship: true,
    // Expected by calculation for Ramadan 1448; the official date follows the moon sighting.
    lastStepOn: '2027-02-08',
    steps: [{ days: 7, task: 'صفحتين قرآن' }, { days: 30, task: '5 صفحات قرآن' }, { days: 30, task: 'جزء قرآن' }]
  },
  {
    title: 'من صفحتين لكتاب',
    icon: '📚',
    isWorship: false,
    steps: [{ days: 7, task: 'اقرا صفحتين' }, { days: 21, task: 'اقرا 5 صفحات' }, { days: 60, task: 'اقرا 10 صفحات' }]
  },
  {
    title: 'من المشي للجري',
    icon: '🏃',
    isWorship: false,
    steps: [{ days: 7, task: '15 دقيقة مشي' }, { days: 30, task: 'نص ساعة مشي' }, { days: 60, task: 'نص ساعة، نصها جري خفيف' }]
  }
];

/** Kits: one task for each length, shortest first, so all three together are 3 tasks a day. */
export const KIT_PRESETS: { title: string; icon: string; parts: { days: number; task: string }[] }[] = [
  {
    title: 'مذاكرة',
    icon: '📖',
    parts: [{ days: 7, task: 'الموبايل بره الأوضة وقت النوم' }, { days: 21, task: 'ساعة مذاكرة من غير موبايل' }, { days: 60, task: 'راجع اللي ذاكرته 10 دقايق' }]
  },
  {
    title: 'قراءة',
    icon: '📚',
    parts: [{ days: 7, task: 'نص ساعة سوشيال بالكتير' }, { days: 21, task: 'اقرا 10 صفحات' }, { days: 66, task: 'لخّص اللي قريته في سطر' }]
  },
  {
    title: 'حركة',
    icon: '🏃',
    parts: [{ days: 7, task: 'في السرير قبل 12' }, { days: 21, task: 'نص ساعة مشي' }, { days: 60, task: '5 دقايق تمارين خفيفة' }]
  }
];
