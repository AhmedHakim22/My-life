import type { TimetableSlot, UniversitySubject } from '../types';
import { getCairoDateString, getCairoTimeString } from '../lib/dateUtils';

export interface Exam {
  date: string;
  /** Whole days from today in Cairo. 0 is today. */
  days: number;
  /** "HH:MM", when the details mention it. */
  startsAt?: string;
}

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The first two times written in the details, such as «13:00 لـ15:00، مدرج 7». */
const hours = (details?: string): string[] => (details?.match(/\b\d{1,2}:\d{2}\b/g) ?? []).map(t => t.padStart(5, '0'));

/** An exam is over after its end time on its day, or from 16:00 when no end is written. */
const isOver = (date: string, subject: UniversitySubject, now: Date): boolean => {
  const today = getCairoDateString(now);
  return date < today || (date === today && getCairoTimeString(now) >= (hours(subject.scheduleDescription)[1] ?? '16:00'));
};

/** The subject's closest exam that is not over yet. */
export function nextExam(subject: UniversitySubject | undefined, now: Date): Exam | null {
  const date = [subject?.midExamDate, subject?.examDate].filter((d): d is string => Boolean(d) && !isOver(d!, subject!, now)).sort()[0];
  if (!date) return null;
  return { date, days: daysBetween(getCairoDateString(now), date), startsAt: hours(subject!.scheduleDescription)[0] };
}

/** Nothing is left to study for a subject once its exam is over. */
export const isSubjectFinished = (subject: UniversitySubject | undefined, now: Date): boolean =>
  Boolean(subject?.examDate && isOver(subject.examDate, subject, now));

/** Lectures stop for the whole term from the day its first final begins. */
export function lecturesStillOn(slots: TimetableSlot[], subjects: UniversitySubject[], now: Date): TimetableSlot[] {
  const today = getCairoDateString(now);
  const term = (s: UniversitySubject) => `${s.academicYear}-${s.semester}`;
  const over = new Set(subjects.filter(s => s.examDate && s.examDate <= today).map(term));
  return slots.filter(slot => {
    const subject = subjects.find(s => s.code === slot.subjectCode);
    return !subject || !over.has(term(subject));
  });
}

export const inDays = (n: number): string => (n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === 2 ? 'بعد يومين' : `بعد ${n} ${n <= 10 ? 'أيام' : 'يوم'}`);
