import { describe, expect, it } from 'vitest';
import type { StudySession, Task, TimetableSlot, UniversitySubject } from '../../types';
import { isSubjectFinished, lecturesStillOn, nextExam } from '../exams';
import { getCairoPrayerTimes } from '../prayer';
import { recommendBestNextAction } from '../recommender';

const subject = (id: string, examDate?: string, extra: Partial<UniversitySubject> = {}): UniversitySubject => ({
  id, name: id, code: id, academicYear: 3, semester: 1, difficulty: 'MEDIUM', createdAt: '', updatedAt: '', examDate,
  scheduleDescription: examDate && '13:00 لـ15:00، مدرج 1', ...extra
});
const lecture = (subjectId: string, extra: Partial<StudySession> = {}): StudySession => ({
  id: `${subjectId}-1`, subjectId, type: 'LECTURE', title: 'الأولى', status: 'STUDIED', fsrsStability: 0, fsrsDifficulty: 0, ...extra
});
const cairo = (day: string, time = '10:00') => new Date(`${day}T${time}:00+02:00`);

/** Four finals, one of them already held. The one furthest away is marked as high focus and ready, as in real use. */
const subjects = [
  subject('done', '2026-12-20'), subject('first', '2026-12-27'),
  subject('second', '2026-12-31', { focus: 'High' }), subject('last', '2027-01-21', { focus: 'High' })
];
const sessions = subjects.map(s => lecture(s.id, s.id === 'first' ? {} : { materialReady: true, studyDone: s.id === 'second' }));
const pick = (now: Date, list = sessions, tasks: Task[] = []) => recommendBestNextAction(tasks, getCairoPrayerTimes(now), subjects, list, now);

describe('Finals', () => {
  it('suggests the closest exam first, and nothing for one that is over', () => {
    const best = pick(cairo('2026-12-25'))!;
    expect([best.task, ...best.alternativeTasks].map(t => t.studySessionId)).toEqual(['first-1', 'second-1', 'last-1']);
    expect(best.rationaleArabic).toContain('امتحان first بعد يومين');
  });

  it('moves on when the exam ends, not before', () => {
    expect(pick(cairo('2026-12-27', '14:59'))!.task.studySessionId).toBe('first-1');
    expect(pick(cairo('2026-12-27', '15:00'))!.task.studySessionId).toBe('second-1');
  });

  it('puts the exam in two days before an old overdue task of a goal', () => {
    const task = { id: 't', title: 'x', priority: 'P1_URGENT_IMPORTANT', status: 'TODO', estimatedMinutes: 30, isLocked: false, dueDate: '2026-12-01', postponementCount: 0, createdAt: '', updatedAt: '' } as Task;
    const best = pick(cairo('2026-12-25'), sessions, [task])!;
    expect(best.task.studySessionId).toBe('first-1');
    expect(best.alternativeTasks.some(t => t.id === 't')).toBe(true);
  });

  it('always follows the order of the exams, whatever step each lecture is on', () => {
    const steps: Partial<StudySession>[] = [{}, { materialReady: true }, { studyDone: true }, { studyDone: true, reviseDone: true }];
    for (let gap = 1; gap <= 4; gap++) for (let days = 0; days <= 14; days++) for (const a of steps) for (const b of steps) {
      const now = cairo('2027-01-01');
      const on = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
      const two = [subject('near', on(days)), subject('far', on(days + gap), { focus: 'High' })];
      const best = recommendBestNextAction([], getCairoPrayerTimes(now), two, [lecture('far', b), lecture('near', a)], now)!;
      expect(best.task.studySessionId, `${days} then ${days + gap}`).toBe('near-1');
    }
  });

  it('reads the day in Cairo and the written hours', () => {
    expect(nextExam(subjects[1], cairo('2026-12-26', '00:10'))).toEqual({ date: '2026-12-27', days: 1, startsAt: '13:00' });
    expect(isSubjectFinished(subject('x'), cairo('2026-12-27'))).toBe(false);
    const noHours = subject('x', '2026-12-27', { scheduleDescription: undefined });
    expect([isSubjectFinished(noHours, cairo('2026-12-27', '15:59')), isSubjectFinished(noHours, cairo('2026-12-27', '16:00'))]).toEqual([false, true]);
  });

  it('stops the lectures of that term only once finals begin', () => {
    const slots = [{ id: 'a', subjectCode: 'first' }, { id: 'b', subjectCode: 'spring' }, { id: 'c', subjectCode: 'unknown' }] as TimetableSlot[];
    const all = [...subjects, subject('spring', undefined, { semester: 2 })];
    expect(lecturesStillOn(slots, all, cairo('2026-12-19')).map(s => s.id)).toEqual(['a', 'b', 'c']);
    expect(lecturesStillOn(slots, all, cairo('2026-12-25')).map(s => s.id)).toEqual(['b', 'c']);
  });
});
