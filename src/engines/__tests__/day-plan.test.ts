import { describe, expect, it } from 'vitest';
import { menuItemFor, matches } from '../../components/sections';
import { describeTask, leftLabel, minutesLabel, planDay, splitTitle, type PlannedItem } from '../dayPlan';
import { getCairoPrayerTimes } from '../prayer';
import type { StudySession, Task, UniversitySubject } from '../../types';

// Friday 25 December 2026, Cairo winter time (UTC+2).
const at = (time: string) => new Date(`2026-12-25T${time}:00+02:00`);
const layout = (items: PlannedItem[], time: string) =>
  Object.fromEntries(planDay(items, getCairoPrayerTimes(at(time)), at(time), true).map(g => [g.part, g.items.map(i => i.id)]));

const quran = { id: 'quran', minutes: 10, after: 'maghrib' as const };
const read = { id: 'read', minutes: 5, after: 'maghrib' as const };
const lecture = { id: 'lecture', minutes: 45 };
const prepare = { id: 'prepare', minutes: 2, after: 'isha' as const };

describe('the day between prayers', () => {
  it('matches the drawing: a long lecture does not fit after Maghrib, so it goes after Isha', () => {
    expect(layout([quran, read, lecture, prepare], '16:00')).toEqual({ maghrib: ['quran', 'read'], isha: ['lecture', 'prepare'] });
  });

  it('names Friday noon and shows short prayer times', () => {
    const groups = planDay([], getCairoPrayerTimes(at('08:00')), at('08:00'), true);
    expect(groups.map(g => g.label)).toEqual(['بعد الجمعة', 'بعد العصر', 'بعد المغرب', 'بعد العشا']);
    expect(groups.every(g => /^\d{1,2}:\d{2}$/.test(g.time!))).toBe(true);
  });

  it('puts a class at its time, before or after the next prayer', () => {
    const early = { id: 'early', minutes: 0, startsAt: '10:00' };
    const late = { id: 'late', minutes: 0, startsAt: '13:00' };
    expect(layout([late, early], '08:00')).toEqual({ now: ['early'], dhuhr: ['late'], asr: [], maghrib: [], isha: [] });
  });

  it('moves a habit to the next prayer when its own has passed, and keeps everything after Isha at night', () => {
    expect(layout([{ id: 'walk', minutes: 20, after: 'asr' }], '16:00')).toEqual({ maghrib: ['walk'], isha: [] });
    expect(layout([quran, lecture, { id: 'class', minutes: 0, startsAt: '22:30' }], '22:00')).toEqual({ isha: ['class', 'quran', 'lecture'] });
  });

  it('never drops an item, even when nothing has room', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, minutes: 90 }));
    for (const time of ['00:30', '06:00', '12:30', '16:00', '19:30', '23:50']) {
      expect(Object.values(layout(many, time)).flat().sort()).toEqual(many.map(t => t.id).sort());
    }
  });
});

describe('words on the day', () => {
  it('counts in Egyptian Arabic', () => {
    expect([0, 1, 2, 5, 12].map(leftLabel)).toEqual(['خلّصت كله', 'حاجة واحدة', 'حاجتين', '5 حاجات', '12 حاجة']);
    expect([2, 5, 45].map(minutesLabel)).toEqual(['دقيقتين', '5 دقايق', '45 دقيقة']);
  });

  it('splits a habit name from its details', () => {
    expect(splitTitle('الورد القرآني (3 صفحات يومياً)')).toEqual({ title: 'الورد القرآني', note: '3 صفحات يومياً' });
    expect(splitTitle('مشي')).toEqual({ title: 'مشي', note: '' });
  });

  it('shows the lecture and its subject instead of the long suggestion text', () => {
    const task = { id: 'synth-study-s1', title: 'مذاكرة: المحاضرة الأولى — Nano' } as Task;
    const subjects = [{ id: 'u1', name: 'Nano' }] as UniversitySubject[];
    const text = (session: Partial<StudySession>) =>
      describeTask(task, { sessions: [{ id: 's1', subjectId: 'u1', title: 'المحاضرة الأولى', ...session } as StudySession], subjects, quizzes: [], assignments: [], goals: [] });
    expect(text({})).toEqual({ title: 'المحاضرة الأولى', note: 'Nano' });
    expect(text({ studyDone: true }).title).toBe('راجع: المحاضرة الأولى');
  });
});

describe('the menu', () => {
  it('puts every page under one of the four items', () => {
    expect(menuItemFor('TODAY')).toBe('TODAY');
    expect(menuItemFor('SCHEDULE')).toBe('GOALS');
    expect(menuItemFor('BOOKS')).toBe('UNIVERSITY');
    expect(menuItemFor('CHALLENGES')).toBe('SECTIONS');
  });

  it('finds a section with or without hamza, and by another word for it', () => {
    expect(matches('الاهداف', 'الأهداف')).toBe(true);
    expect(matches('قران', 'العبادات', 'صلاة قرآن')).toBe(true);
    expect(matches('كيميا', 'الجامعة')).toBe(false);
  });
});
