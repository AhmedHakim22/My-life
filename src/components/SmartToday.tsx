import React, { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Clock, Moon, Plus, Search, Sun } from 'lucide-react';
import { db } from '../db';
import { useAppStore } from '../stores/appStore';
import { fireConfettiSuccess } from '../lib/confetti';
import { addDaysToDateString, getArabicDayFromDate, getCairoDateString, getCairoSaturdayWeekStart, getCairoTimeString } from '../lib/dateUtils';
import { getCairoPrayerTimes } from '../engines/prayer';
import { generateWeeklySchedulePlan, lectureEnd } from '../engines/scheduler';
import {
  describeTask, leftLabel, minutesLabel, nextLectureStep, nextPart, planDay, prayerName, splitTitle, type PlannedItem
} from '../engines/dayPlan';
import { lecturesStillOn, nextExam } from '../engines/exams';
import type { Habit, Task } from '../types';
import { MermahCard } from './today/MermahCard';
import { NextStep, readFocus, saveFocus, type Focus } from './today/NextStep';
import { Fold, Heading, Row } from './today/rows';
import { TaskSheet } from './today/TaskSheet';
import { Upcoming } from './today/Upcoming';

const MOVEMENT_GOAL = 20;
const QURAN_GOAL = 3;
const PREPARED_KEY = 'masaar_prepared_for_v1';

interface TodayItem extends PlannedItem {
  title: string;
  note?: string;
  /** Can be ticked here. Otherwise it opens a page. */
  tick: boolean;
  /** Shown but never counted as left. */
  optional?: boolean;
  onTap: () => void;
  onMore?: () => void;
}

/** The time, refreshed every half minute and when the app comes back to the screen. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

export const SmartToday: React.FC = () => {
  const {
    prayerDstMode, bestNextAction, tasks, goals, timetableSlots, availabilityRules, quranLogs, movementLogs,
    completeTask, uncompleteTask, postponeTask, readTwoPagesAction, undoReadTwoPagesAction,
    bookDetails, habits, habitLogs, toggleHabitToday, setActiveTab, setQuickCaptureOpen, challenges, challengeLogs,
    toggleChallengeTaskToday, universitySubjects, studySessions, academicQuizzes, academicAssignments, schedulePlans,
    toggleLectureStep, toggleQuizPrepared, toggleAssignmentCompleted, showToast
  } = useAppStore();

  const now = useNow();
  const today = getCairoDateString(now);
  const prayers = useMemo(() => getCairoPrayerTimes(now, prayerDstMode), [now, prayerDstMode]);
  const day = getArabicDayFromDate(today);
  const isFriday = day === 'الجمعة';

  const [skipped, setSkipped] = useState<string[]>([]);
  const [focus, setFocusState] = useState<Focus | null>(readFocus);
  const [sheetTask, setSheetTask] = useState<Task | null>(null);
  const [undo, setUndo] = useState<{ title: string; run: () => Promise<void> } | null>(null);
  const [preparedOn, setPreparedOn] = useState(() => localStorage.getItem(PREPARED_KEY));

  const setFocus = (next: Focus | null) => {
    saveFocus(next);
    setFocusState(next);
  };

  // ---- Tasks: the recommender's order, then whatever else is due by today ----
  const isPending = (t: Task) => t.status === 'TODO' || t.status === 'IN_PROGRESS';
  const suggested = bestNextAction ? [bestNextAction.task, ...bestNextAction.alternativeTasks] : [];
  const known = new Set(suggested.map(t => t.id));
  const queue = [...suggested, ...tasks.filter(t => isPending(t) && !known.has(t.id) && t.dueDate !== undefined && t.dueDate <= today)].filter(
    t => !skipped.includes(t.id)
  );
  const focusTask = focus && (focus.task.id.startsWith('synth-') || tasks.some(t => t.id === focus.task.id && isPending(t))) ? focus.task : null;
  const hero = focusTask ?? queue[0] ?? null;
  const rest = queue.filter(t => t.id !== hero?.id).slice(0, 3);
  const describe = (t: Task) =>
    describeTask(t, { sessions: studySessions, subjects: universitySubjects, quizzes: academicQuizzes, assignments: academicAssignments, goals });

  const finish = async (task: Task) => {
    fireConfettiSuccess();
    const { title } = describe(task);
    if (focus?.task.id === task.id) setFocus(null);
    let revert = () => uncompleteTask(task.id);
    if (task.id.startsWith('synth-study-')) {
      const id = task.id.slice('synth-study-'.length);
      const session = studySessions.find(s => s.id === id);
      if (!session) return;
      const step = nextLectureStep(session);
      revert = () => toggleLectureStep(id, step);
      await toggleLectureStep(id, step);
    } else if (task.id.startsWith('synth-quiz-')) {
      const id = task.id.slice('synth-quiz-'.length);
      revert = () => toggleQuizPrepared(id);
      await toggleQuizPrepared(id);
    } else if (task.id.startsWith('synth-assign-')) {
      const id = task.id.slice('synth-assign-'.length);
      revert = () => toggleAssignmentCompleted(id);
      await toggleAssignmentCompleted(id);
    } else {
      await completeTask(task.id);
    }
    // One step of a lecture or quiz is enough for today, so it does not come straight back.
    setSkipped(prev => [...prev, task.id]);
    setUndo({
      title,
      run: async () => {
        await revert();
        setSkipped(prev => prev.filter(id => id !== task.id));
      }
    });
  };

  const later = (task: Task) => {
    if (task.id.startsWith('synth-')) {
      setSkipped(prev => [...prev, task.id]);
      showToast('ماشي، مش هتظهر تاني دلوقتي');
    } else if (task.postponementCount >= 2) {
      setSheetTask(task);
    } else {
      void postponeTask(task.id);
    }
  };

  // ---- Habits ----
  const isDone = (h: Habit) => h.lastCompletedDate === today || habitLogs.some(l => l.habitId === h.id && l.date === today && l.status === 'COMPLETED');
  const quranPages = quranLogs.filter(q => q.date === today).reduce((sum, q) => sum + q.pagesRead, 0);
  const movedMinutes = movementLogs.filter(m => m.date === today).reduce((sum, m) => sum + m.durationMinutes, 0);
  const book = bookDetails.find(b => b.shelf === 'Reading') ?? bookDetails[0];

  const toggleReading = async (habit: Habit) => {
    if (!isDone(habit)) {
      if (!book || book.currentPage >= book.totalPages) return toggleHabitToday(habit.id);
      fireConfettiSuccess();
      return readTwoPagesAction(book.resourceId);
    }
    const sessions = await db.readingSessions.where('date').equals(today).sortBy('createdAt');
    const last = sessions[sessions.length - 1];
    return last ? undoReadTwoPagesAction(last.bookResourceId) : toggleHabitToday(habit.id);
  };

  const habitItems: TodayItem[] = habits.map(habit => {
    const done = isDone(habit);
    const { title, note } = splitTitle(habit.title);
    const streak = habit.streakCount >= 2 ? `${habit.streakCount} ${habit.streakCount <= 10 ? 'أيام' : 'يوم'} ورا بعض` : '';
    const isRest = habit.restDays?.includes(now.getDay()) && !done;
    const item = { id: habit.id, tick: true, done, optional: isRest };
    const notes = (first: string) => [first, isRest ? 'النهارده راحة' : streak].filter(Boolean).join('، ');
    if (habit.id === 'habit-quran') {
      const partial = !done && quranPages > 0 ? `قريت ${quranPages} من ${QURAN_GOAL}` : note.replace(/\s*يومي[اً]+$/, '');
      return { ...item, minutes: 10, after: 'maghrib', title, note: notes(partial), onTap: () => tapHabit(habit) };
    }
    if (habit.id === 'habit-read-2-pages') {
      return {
        ...item,
        minutes: 5,
        after: 'maghrib',
        title: 'اقرا صفحتين',
        note: notes(book ? `إنت في صفحة ${book.currentPage} من ${book.totalPages}` : ''),
        onTap: () => void toggleReading(habit)
      };
    }
    return { ...item, minutes: 10, title, note: notes(note), onTap: () => tapHabit(habit) };
  });

  function tapHabit(habit: Habit) {
    if (!isDone(habit)) fireConfettiSuccess();
    void toggleHabitToday(habit.id);
  }

  // ---- The rest of the day, between prayers ----
  const clock = getCairoTimeString(now);
  const lectures = useMemo(() => lecturesStillOn(timetableSlots, universitySubjects, now), [timetableSlots, universitySubjects, today]);
  const items: TodayItem[] = [
    ...universitySubjects.flatMap((subject): TodayItem[] => {
      const exam = nextExam(subject, now);
      return exam?.days !== 0
        ? []
        : [{
            id: `exam-${subject.id}`,
            tick: false,
            minutes: 0,
            ...(exam.startsAt ? { startsAt: exam.startsAt } : { after: 'dhuhr' as const }),
            title: `امتحان ${subject.name}`,
            note: subject.scheduleDescription,
            onTap: () => setActiveTab('UNIVERSITY')
          }];
    }),
    ...lectures
      .filter(s => s.day === day && (lectureEnd(s) ?? s.startTime) > clock)
      .map((s): TodayItem => ({
        id: s.id,
        tick: false,
        minutes: 0,
        startsAt: s.startTime,
        title: s.subjectName,
        note: `${s.startTime}${lectureEnd(s) ? ` لـ${s.endTime}` : ''}، ${s.format === 'Online' ? 'أونلاين' : s.hall}`,
        onTap: () => setActiveTab('UNIVERSITY')
      })),
    {
      id: 'movement',
      tick: false,
      minutes: movedMinutes >= MOVEMENT_GOAL ? 0 : MOVEMENT_GOAL,
      after: 'asr',
      title: `اتحرك ${MOVEMENT_GOAL} دقيقة`,
      note: movedMinutes >= MOVEMENT_GOAL ? `عملت ${minutesLabel(movedMinutes)}` : movedMinutes > 0 ? `عملت ${movedMinutes} من ${MOVEMENT_GOAL}` : 'سجّلها من الرياضة',
      onTap: () => setActiveTab('FITNESS')
    },
    ...habitItems,
    ...rest.map((task): TodayItem => {
      const { title, note } = describe(task);
      const isSuggestion = task.id.startsWith('synth-');
      return {
        id: task.id,
        tick: true,
        done: false,
        minutes: task.estimatedMinutes,
        title: `${title}، ${minutesLabel(task.estimatedMinutes)}`,
        note: [note, task.postponementCount > 0 ? `اتأجلت ${task.postponementCount === 1 ? 'مرة' : task.postponementCount === 2 ? 'مرتين' : `${task.postponementCount} مرات`}` : ''].filter(Boolean).join('، '),
        onTap: () => void finish(task),
        onMore: () => (isSuggestion ? later(task) : setSheetTask(task))
      };
    }),
    {
      id: 'prepare',
      tick: true,
      minutes: 2,
      after: 'isha',
      done: preparedOn === today,
      title: 'جهّز بكرة',
      note: 'دقيقتين',
      onTap: () => {
        const next = preparedOn === today ? '' : today;
        localStorage.setItem(PREPARED_KEY, next);
        setPreparedOn(next);
      }
    }
  ];
  const groups = planDay(items, prayers, now, isFriday);
  const left = items.filter(i => i.tick && !i.done && !i.optional).length;
  const next = nextPart(prayers, now);

  // ---- Alerts and lists under the day ----
  const weekStart = getCairoSaturdayWeekStart(today);
  const weeklyPlan = useMemo(
    () =>
      schedulePlans.find(p => p.weekStartDate === weekStart && p.status === 'COMMITTED') ??
      generateWeeklySchedulePlan({ tasks, timetableSlots: lectures, availabilityRules, goals, weekStartDate: weekStart }).plan,
    [schedulePlans, tasks, lectures, availabilityRules, goals, weekStart]
  );
  const completed = tasks.filter(t => t.status === 'DONE').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const activeChallenges = challenges.filter(c => c.status === 'ACTIVE');
  const doneIn = (id: string) => challengeLogs.find(l => l.challengeId === id && l.date === today)?.completedTaskIds ?? [];

  const heroText = hero && describe(hero);
  const dateLabel = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(now);

  return (
    <div className="pt-6 space-y-5 max-w-xl mx-auto">
      <header className="flex items-center gap-2.5">
        <div className="flex-1 min-w-0">
          <h1 className="arena-title text-[26px]">أهلًا يا أحمد</h1>
          <p className="text-[15px] text-[var(--muted)]">{dateLabel.replace('،', '')}</p>
        </div>
        <button type="button" aria-label="دوّر على قسم" onClick={() => setActiveTab('SECTIONS')} className="w-[46px] h-[46px] shrink-0 rounded-2xl bg-[var(--panel)] grid place-items-center cursor-pointer">
          <Search className="w-[22px] h-[22px]" />
        </button>
        <button type="button" aria-label="أضف حاجة" onClick={() => setQuickCaptureOpen(true)} className="w-[46px] h-[46px] shrink-0 rounded-2xl bg-[var(--panel)] grid place-items-center cursor-pointer">
          <Plus className="w-[22px] h-[22px]" />
        </button>
      </header>

      {hero && heroText ? (
        <NextStep
          key={hero.id}
          task={hero}
          title={heroText.title}
          note={heroText.note}
          until={next ? `لحد ${prayerName(next, isFriday)}` : 'قبل ما تنام'}
          why={hero.id === bestNextAction?.task.id ? bestNextAction.rationaleArabic : ''}
          focus={focusTask ? focus : null}
          onStart={() => setFocus({ task: hero, startedAt: Date.now() })}
          onStop={() => setFocus(null)}
          onDone={() => void finish(hero)}
          onLater={() => later(hero)}
        />
      ) : (
        <section className="arena-panel space-y-3">
          <h2 className="arena-title text-xl">مفيش حاجة مستعجلة دلوقتي</h2>
          <button type="button" onClick={() => setQuickCaptureOpen(true)} className="arena-btn arena-btn-main w-full">
            <Plus className="w-5 h-5" aria-hidden="true" />
            <span>أضف مهمة</span>
          </button>
        </section>
      )}

      {hero && !hero.id.startsWith('synth-') && hero.postponementCount >= 3 && !focusTask && (
        <Row title="المهمة دي اتأجلت كذا مرة" note="قسّمها أو أجّلها أسبوع أو امسحها" onTap={() => setSheetTask(hero)} />
      )}

      {undo && (
        <div role="status" className="min-h-[56px] ps-4 pe-1.5 rounded-[18px] bg-[var(--raise)] flex items-center gap-3 sticky top-2 z-10">
          <span className="flex-1 min-w-0 truncate text-[15px] font-semibold">خلّصت: {undo.title}</span>
          <button
            type="button"
            onClick={() => {
              setUndo(null);
              void undo.run();
            }}
            className="min-h-[44px] px-3 font-bold text-[var(--accent)] cursor-pointer"
          >
            رجّعها
          </button>
        </div>
      )}

      <section className="space-y-3" aria-label="باقي يومك">
        <Heading side={leftLabel(left)}>باقي يومك</Heading>
        <div className="relative space-y-2">
          <span aria-hidden="true" className="absolute start-[17px] top-5 bottom-8 w-0.5 bg-[var(--line)]" />
          {groups.map(group => {
            const Icon = group.part === 'now' ? Clock : group.part === 'isha' || group.part === 'fajr' ? Moon : Sun;
            return (
              <React.Fragment key={group.part}>
                <div className="relative min-h-[44px] flex items-center gap-3">
                  <span className="w-9 h-9 shrink-0 rounded-full bg-[var(--bg)] border-2 border-[var(--accent)] text-[var(--accent)] grid place-items-center">
                    <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                  </span>
                  <h3 className="flex-1 text-[17px] font-bold">{group.label}</h3>
                  {group.time && <span className="text-[15px] text-[var(--muted)] tabular-nums">{group.time}</span>}
                </div>
                {group.items.map(item => (
                  <div key={item.id} className="ms-12">
                    <Row title={item.title} note={item.note} done={item.tick ? Boolean(item.done) : undefined} onTap={item.onTap} onMore={item.onMore} />
                  </div>
                ))}
              </React.Fragment>
            );
          })}
        </div>
      </section>

      <Upcoming now={now} />

      {weeklyPlan.isOverloaded && (
        <button type="button" onClick={() => setActiveTab('SCHEDULE')} className="arena-panel w-full flex items-center gap-3 text-start text-[15px] font-semibold cursor-pointer">
          <CircleAlert className="w-5 h-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <span>أسبوعك زايد {Math.round((weeklyPlan.unscheduledMinutes / 60) * 10) / 10} ساعة. خفّفه من الجدول.</span>
        </button>
      )}

      {activeChallenges.map(c => {
        const done = doneIn(c.id);
        return (
          <Fold key={c.id} title={c.title} side={`${done.length} من ${c.tasks.length}`}>
            {c.tasks.map(t => (
              <Row key={t.id} title={t.title} note={minutesLabel(t.durationMinutes)} done={done.includes(t.id)} onTap={() => void toggleChallengeTaskToday(c.id, t.id)} />
            ))}
          </Fold>
        );
      })}

      {completed.length > 0 && (
        <Fold title="مهام خلّصتها" side={String(completed.length)}>
          {completed.map(t => (
            <Row key={t.id} title={t.title} done onTap={() => void uncompleteTask(t.id)} onMore={() => setSheetTask(t)} />
          ))}
        </Fold>
      )}

      <MermahCard onOpen={() => setActiveTab('CHALLENGES')} />

      {sheetTask && <TaskSheet task={sheetTask} onClose={() => setSheetTask(null)} />}
    </div>
  );
};
