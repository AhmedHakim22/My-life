import type { AcademicAssignment, AcademicQuiz, Goal, StudySession, Task, UniversitySubject } from '../types';
import type { DayPrayersResult } from './prayer';
import { getCairoTimeString } from '../lib/dateUtils';

export type DayPart = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface PlannedItem {
  id: string;
  minutes: number;
  /** The prayer this usually comes after. Without one, it goes where there is room. */
  after?: DayPart;
  /** A fixed Cairo time, "HH:MM". */
  startsAt?: string;
  done?: boolean;
}

export interface DayGroup<T extends PlannedItem> {
  /** "now" is what is left of the time before the next prayer. */
  part: DayPart | 'now';
  label: string;
  time?: string;
  items: T[];
}

const PARTS: DayPart[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const NAMES: Record<DayPart, string> = { fajr: 'الفجر', dhuhr: 'الضهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشا' };
const PRAYER_MINUTES = 30;
const DAY_ENDS = 23 * 60 + 30;

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** On Friday the noon prayer is the Friday prayer. */
export const prayerName = (part: DayPart, isFriday: boolean): string => (part === 'dhuhr' && isFriday ? 'الجمعة' : NAMES[part]);

/** The next of the five prayers today, or null after Isha. Sunrise is not a prayer. */
export const nextPart = (prayers: DayPrayersResult, now: Date): DayPart | null =>
  PARTS.find(p => prayers[p].time.getTime() > now.getTime()) ?? null;

/**
 * Lays the rest of the day out between prayers, by fixed rules:
 * a fixed time stays at its time, a habit follows its usual prayer (or the next one if that has passed),
 * and everything else goes, in order, into the first stretch that still has room.
 */
export function planDay<T extends PlannedItem>(items: T[], prayers: DayPrayersResult, now: Date, isFriday: boolean): DayGroup<T>[] {
  const next = nextPart(prayers, now);
  const parts = next ? PARTS.slice(PARTS.indexOf(next)) : (['isha'] as DayPart[]);
  const starts = parts.map(p => toMinutes(getCairoTimeString(prayers[p].time)));
  const room = parts.map((_, i) => (starts[i + 1] ?? DAY_ENDS) - starts[i] - PRAYER_MINUTES);
  const placed = new Map<T, number>();

  const put = (item: T, index: number) => {
    placed.set(item, index);
    if (index >= 0 && !item.done) room[index] -= item.minutes;
  };

  for (const item of items) {
    if (item.startsAt) {
      const at = toMinutes(item.startsAt);
      const index = starts.filter(s => s <= at).length - 1;
      put(item, next ? index : 0);
    } else if (item.after) {
      put(item, Math.max(0, parts.indexOf(item.after)));
    }
  }
  for (const item of items) {
    if (placed.has(item)) continue;
    const index = room.findIndex(free => free >= item.minutes);
    put(item, index === -1 ? parts.length - 1 : index);
  }

  const inGroup = (index: number) => {
    const group = items.filter(i => placed.get(i) === index);
    const fixed = group.filter(i => i.startsAt).sort((a, b) => a.startsAt!.localeCompare(b.startsAt!));
    return [...fixed, ...group.filter(i => !i.startsAt)];
  };

  const groups: DayGroup<T>[] = parts.map((part, i) => ({
    part,
    label: `بعد ${prayerName(part, isFriday)}`,
    time: prayers[part].timeFormatted.replace(/^0/, '').replace(/\s.*$/, ''),
    items: inGroup(i)
  }));
  const beforeNext = inGroup(-1);
  return beforeNext.length && next ? [{ part: 'now', label: `قبل ${prayerName(next, isFriday)}`, items: beforeNext }, ...groups] : groups;
}

export const leftLabel = (left: number): string =>
  left === 0 ? 'خلّصت كله' : left === 1 ? 'حاجة واحدة' : left === 2 ? 'حاجتين' : `${left} ${left <= 10 ? 'حاجات' : 'حاجة'}`;

export const minutesLabel = (n: number): string => (n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتين' : `${n} ${n >= 3 && n <= 10 ? 'دقايق' : 'دقيقة'}`);

/** "Name (3 pages)" becomes a title and a note. */
export function splitTitle(title: string): { title: string; note: string } {
  const match = title.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  return match ? { title: match[1], note: match[2] } : { title, note: '' };
}

interface TaskSources {
  sessions: StudySession[];
  subjects: UniversitySubject[];
  quizzes: AcademicQuiz[];
  assignments: AcademicAssignment[];
  goals: Goal[];
}

export type LectureStep = 'study' | 'revise' | 'solve';

export const nextLectureStep = (s: StudySession): LectureStep => (!s.studyDone ? 'study' : !s.reviseDone ? 'revise' : 'solve');

const STEP_TITLE: Record<LectureStep, string> = { study: '', revise: 'راجع: ', solve: 'حل على: ' };

/** A short title with what it belongs to under it. Suggestions made from lectures, quizzes and assignments have ids starting with "synth-". */
export function describeTask(task: Task, { sessions, subjects, quizzes, assignments, goals }: TaskSources): { title: string; note: string } {
  if (task.id.startsWith('synth-study-')) {
    const session = sessions.find(s => s.id === task.id.slice('synth-study-'.length));
    if (session) {
      return {
        title: STEP_TITLE[nextLectureStep(session)] + session.title,
        note: subjects.find(s => s.id === session.subjectId)?.name ?? 'الجامعة'
      };
    }
  }
  if (task.id.startsWith('synth-quiz-')) {
    const quiz = quizzes.find(q => q.id === task.id.slice('synth-quiz-'.length));
    if (quiz) return { title: `ذاكر للكويز: ${quiz.topic}`, note: quiz.subjectName };
  }
  if (task.id.startsWith('synth-assign-')) {
    const assignment = assignments.find(a => a.id === task.id.slice('synth-assign-'.length));
    if (assignment) return { title: `خلّص الواجب: ${assignment.taskName}`, note: assignment.subjectName };
  }
  return { title: task.title, note: goals.find(g => g.id === task.goalId)?.title ?? '' };
}
