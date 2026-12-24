import React, { useState, useMemo } from 'react';
import { 
  Sparkles, 
  CheckCircle2, 
  Clock, 
  BookOpen, 
  Flame, 
  AlertCircle, 
  RotateCcw,
  ArrowRight,
  Sun,
  GraduationCap,
  Cloud,
  Compass,
  ChevronRight,
  ChevronDown,
  Zap,
  Target,
  Moon,
  Dumbbell,
  Calendar,
  AlertTriangle,
  School,
  Trash2,
  Trophy,
  Plus,
  Check,
  CheckSquare,
  X
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { CloudSyncModal } from './CloudSyncModal';
import { fireConfettiSuccess } from '../lib/confetti';
import { getCairoDateString, getCairoTomorrowDateString, getCairoSaturdayWeekStart } from '../lib/dateUtils';
import { generateWeeklySchedulePlan } from '../engines/scheduler';
import { getCalendarDaysDiff } from '../engines/recommender';
import type { StudySession, Task } from '../types';

export const SmartToday: React.FC = () => {
  const { 
    prayers, 
    bestNextAction, 
    tasks, 
    goals,
    timetableSlots,
    availabilityRules,
    quranLogs,
    movementLogs,
    completeTask, 
    uncompleteTask,
    toggleTaskStatus,
    postponeTask, 
    deleteTask,
    addTask,
    readTwoPagesAction,
    undoReadTwoPagesAction,
    bookDetails, 
    habits, 
    habitLogs, 
    toggleHabitToday,
    rankProgress,
    setActiveTab,
    syncStatus,
    challenges,
    challengeLogs,
    toggleChallengeTaskToday,
    universitySubjects,
    studySessions,
    academicQuizzes,
    academicAssignments,
    schedulePlans,
    toggleLectureStep,
    toggleQuizPrepared,
    toggleAssignmentCompleted,
    showToast
  } = useAppStore();

  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [lastCompletedTaskId, setLastCompletedTaskId] = useState<string | null>(null);
  const [lastCompletedHabitId, setLastCompletedHabitId] = useState<string | null>(null);
  const [justReadBookId, setJustReadBookId] = useState<string | null>(null);
  const [showCompletedTasks, setShowCompletedTasks] = useState(false);
  const [interventionTask, setInterventionTask] = useState<Task | null>(null);
  const [dismissedSynthIds, setDismissedSynthIds] = useState<string[]>([]);

  const currentReadingBook = bookDetails.find(b => b.shelf === 'Reading') || bookDetails[0];
  const pendingTasks = tasks.filter(t => t.status === 'TODO' || t.status === 'IN_PROGRESS');
  const completedTasks = tasks.filter(t => t.status === 'DONE');
  const activeChallenges = challenges.filter(c => c.status === 'ACTIVE');

  // Filter out any dismissed synthetic academic tasks
  const activeBestNextAction = useMemo(() => {
    if (!bestNextAction) return null;
    if (dismissedSynthIds.includes(bestNextAction.task.id)) {
      const alt = bestNextAction.alternativeTasks.find(t => !dismissedSynthIds.includes(t.id));
      if (!alt) return null;
      return {
        ...bestNextAction,
        task: alt
      };
    }
    return bestNextAction;
  }, [bestNextAction, dismissedSynthIds]);

  // Truthful Top 3 ranked priorities according to recommendation engine & real pending tasks
  const todayTasks = useMemo(() => {
    const list: Task[] = [];
    const seenIds = new Set<string>();

    if (activeBestNextAction && !dismissedSynthIds.includes(activeBestNextAction.task.id)) {
      list.push(activeBestNextAction.task);
      seenIds.add(activeBestNextAction.task.id);
    }

    if (activeBestNextAction?.alternativeTasks) {
      for (const alt of activeBestNextAction.alternativeTasks) {
        if (!seenIds.has(alt.id) && !dismissedSynthIds.includes(alt.id)) {
          list.push(alt);
          seenIds.add(alt.id);
        }
      }
    }

    // Always ensure real pending tasks are populated if fewer than 3
    for (const pt of pendingTasks) {
      if (!seenIds.has(pt.id)) {
        list.push(pt);
        seenIds.add(pt.id);
      }
    }

    return list.filter(t => t.id !== activeBestNextAction?.task.id).slice(0, 3);
  }, [activeBestNextAction, pendingTasks, dismissedSynthIds]);

  // Format today date in Arabic
  const now = new Date();
  const todayFormatted = now.toLocaleDateString('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  // Approaching quizzes within 3 days for alert banner
  const imminentQuizzes = academicQuizzes.filter(q => {
    if (q.prepared && q.attended) return false;
    const diff = getCalendarDaysDiff(q.quizDate, now);
    return diff >= 0 && diff <= 3;
  }).sort((a, b) => getCalendarDaysDiff(a.quizDate, now) - getCalendarDaysDiff(b.quizDate, now));

  // Approaching assignments within 3 days for alert banner
  const imminentAssignments = academicAssignments.filter(a => {
    if (a.submitted) return false;
    const diff = getCalendarDaysDiff(a.deadline, now);
    return diff >= 0 && diff <= 3;
  }).sort((a, b) => getCalendarDaysDiff(a.deadline, now) - getCalendarDaysDiff(b.deadline, now));

  const arabicDays: ('الأحد' | 'الاثنين' | 'الثلاثاء' | 'الأربعاء' | 'الخميس' | 'الجمعة' | 'السبت')[] = [
    'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'
  ];
  const todayArabicDay = arabicDays[now.getDay()];
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const todayStr = getCairoDateString();

  // Next university class today
  const todaySlots = timetableSlots.filter(s => s.day === todayArabicDay);
  const upcomingSlots = todaySlots
    .map(s => {
      const [h, m] = s.startTime.split(':').map(Number);
      return { ...s, startMinutes: h * 60 + m };
    })
    .filter(s => s.startMinutes >= currentMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes);
  const nextClass = upcomingSlots[0] || null;

  // Domain pulses
  const todayQuranPages = quranLogs
    .filter(q => q.date === todayStr)
    .reduce((sum, q) => sum + q.pagesRead, 0);

  const todayMovementMinutes = movementLogs
    .filter(m => m.date === todayStr)
    .reduce((sum, m) => sum + m.durationMinutes, 0);

  const hour = Math.floor(currentMinutes / 60);
  const greeting = hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
  const formatWait = (minutes: number) =>
    minutes < 60 ? `${minutes} دقيقة` : `${Math.floor(minutes / 60)} س${minutes % 60 ? ` و${minutes % 60} د` : ''}`;
  const doneHabits = habits.filter(h =>
    h.lastCompletedDate === todayStr || habitLogs.some(l => l.habitId === h.id && l.date === todayStr && l.status === 'COMPLETED')
  ).length;
  const dayProgress = [
    { label: 'القرآن', done: todayQuranPages, target: 3, unit: ' ص', color: 'bg-emerald-400', onOpen: () => setActiveTab('FAITH') },
    { label: 'الحركة', done: todayMovementMinutes, target: 20, unit: ' د', color: 'bg-rose-400', onOpen: () => setActiveTab('FITNESS') },
    {
      label: 'العادات',
      done: doneHabits,
      target: habits.length,
      unit: '',
      color: 'bg-amber-400',
      onOpen: () => document.getElementById('today-habits')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  ];

  // Weekly capacity overload (saved committed plan if exists, else dynamic calculation)
  const currentSat = getCairoSaturdayWeekStart();
  const savedCommittedPlan = schedulePlans.find(p => p.weekStartDate === currentSat && p.status === 'COMMITTED');
  const weeklyPlan = savedCommittedPlan || generateWeeklySchedulePlan({
    tasks,
    timetableSlots,
    availabilityRules,
    goals,
    weekStartDate: currentSat
  }).plan;

  const handleCompleteTask = async (taskId: string) => {
    fireConfettiSuccess();
    setLastCompletedTaskId(taskId);

    if (taskId.startsWith('synth-study-')) {
      const sessionId = taskId.replace('synth-study-', '');
      const session = studySessions.find(s => s.id === sessionId);
      if (session) {
        const step = (session.studyDone && !session.reviseDone) ? 'revise' : (!session.studyDone ? 'study' : 'solve');
        await toggleLectureStep(sessionId, step);
        setDismissedSynthIds(prev => [...prev, taskId]);
        showToast('ممتاز! تم تسجيل إنجاز المحاضرة بنجاح 🎓');
      }
    } else if (taskId.startsWith('synth-quiz-')) {
      const quizId = taskId.replace('synth-quiz-', '');
      await toggleQuizPrepared(quizId);
      setDismissedSynthIds(prev => [...prev, taskId]);
      showToast('تم تسجيل التحضير للكويز بنجاح 📝');
    } else if (taskId.startsWith('synth-assign-')) {
      const assignId = taskId.replace('synth-assign-', '');
      await toggleAssignmentCompleted(assignId);
      setDismissedSynthIds(prev => [...prev, taskId]);
      showToast('تم تسجيل إنجاز التكليف بنجاح 📋');
    } else {
      await completeTask(taskId);
    }
  };

  const handleReadTwoPages = async (resourceId: string) => {
    fireConfettiSuccess();
    setJustReadBookId(resourceId);
    await readTwoPagesAction(resourceId);
  };

  const handleToggleHabit = async (habitId: string) => {
    const todayStr = getCairoDateString();
    const habit = habits.find(h => h.id === habitId);
    const isCurrentlyDone = habitLogs.some(l => l.habitId === habitId && l.date === todayStr && l.status === 'COMPLETED')
      || (habit && habit.lastCompletedDate === todayStr);

    if (!isCurrentlyDone) {
      fireConfettiSuccess();
      setLastCompletedHabitId(habitId);
    } else {
      setLastCompletedHabitId(null);
    }
    await toggleHabitToday(habitId);
  };

  return (
    <div className="space-y-4 pb-24 pt-3 relative">
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-black text-white">{greeting} يا أحمد</h1>
          <p className="text-sm text-slate-400">{todayFormatted}</p>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('JOURNAL')}
          aria-label={`رتبتك ${rankProgress.currentRank.titleArabic}، ${rankProgress.totalXP} نقطة`}
          className="min-h-[44px] shrink-0 flex items-center gap-2 text-sm font-bold text-slate-300 pressable cursor-pointer"
        >
          <GraduationCap className="w-5 h-5 text-purple-300" />
          <span>{rankProgress.totalXP} نقطة</span>
        </button>
      </header>

      {/* What is coming next: prayer and class */}
      <section className="apple-card rounded-[22px] grid grid-cols-2 divide-x divide-x-reverse divide-white/[0.08]" aria-label="الجاي">
        <button type="button" onClick={() => setActiveTab('FAITH')} className="min-h-[64px] px-4 py-2.5 text-right cursor-pointer">
          <span className="block text-sm font-bold text-white">{prayers.nextPrayer.nameArabic} {prayers.nextPrayer.timeFormatted}</span>
          <span className="block text-sm text-emerald-300">باقي {formatWait(prayers.freeWindowMinutes)}</span>
        </button>
        <button type="button" onClick={() => setActiveTab('UNIVERSITY')} className="min-h-[64px] px-4 py-2.5 text-right min-w-0 cursor-pointer">
          <span className="block text-sm font-bold text-white truncate">{nextClass ? nextClass.subjectName : 'الجامعة'}</span>
          <span className="block text-sm text-purple-300">
            {nextClass ? `الساعة ${nextClass.startTime}` : todaySlots.length > 0 ? 'محاضراتك خلصت' : 'مفيش محاضرات'}
          </span>
        </button>
      </section>

      {/* The single next step */}
      {activeBestNextAction ? (
        <section className="rounded-[28px] p-5 space-y-4 bg-[#6cc3ff] text-[#06203a]" aria-label="خطوتك الجاية">
          <div className="space-y-1">
            <p className="text-sm font-bold">ابدأ بدي، {activeBestNextAction.task.estimatedMinutes} دقيقة</p>
            <h2 className="text-xl sm:text-2xl font-black leading-snug break-words">{activeBestNextAction.task.title}</h2>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleCompleteTask(activeBestNextAction.task.id)}
              className="flex-1 min-h-[52px] rounded-2xl bg-[#06203a] text-white text-base font-bold flex items-center justify-center gap-2 pressable cursor-pointer"
            >
              <Check className="w-5 h-5 stroke-[3]" />
              <span>خلصتها</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                if (activeBestNextAction.task.id.startsWith('synth-')) {
                  setDismissedSynthIds(prev => [...prev, activeBestNextAction.task.id]);
                  showToast('اتأجلت لبعدين النهارده');
                } else if (activeBestNextAction.task.postponementCount >= 2) {
                  setInterventionTask(activeBestNextAction.task);
                } else {
                  await postponeTask(activeBestNextAction.task.id);
                }
              }}
              className="min-h-[52px] px-5 rounded-2xl border-2 border-[#06203a]/40 text-base font-bold pressable cursor-pointer"
            >
              مش دلوقتي
            </button>
          </div>
          <details className="text-sm">
            <summary className="min-h-[44px] flex items-center font-bold underline underline-offset-4 cursor-pointer">ليه دي بالذات؟</summary>
            <p className="leading-relaxed">{activeBestNextAction.rationaleArabic}</p>
            {!activeBestNextAction.task.id.startsWith('synth-') && (
              <button
                type="button"
                onClick={() => void deleteTask(activeBestNextAction.task.id)}
                className="min-h-[44px] mt-1 flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>امسح المهمة</span>
              </button>
            )}
          </details>
        </section>
      ) : (
        <section className="apple-card rounded-[28px] p-6 text-center space-y-1">
          <h2 className="text-lg font-bold text-white">مفيش حاجة مستنياك دلوقتي</h2>
          <p className="text-sm text-slate-400">زوّد مهمة من زرار الإضافة، أو كمّل عاداتك تحت.</p>
        </section>
      )}

      {/* Today's progress. Tapping a bar opens the place where it is logged. */}
      <section className="grid grid-cols-3 gap-2" aria-label="تقدم النهارده">
        {dayProgress.map(item => (
          <button
            key={item.label}
            type="button"
            onClick={item.onOpen}
            className="apple-card rounded-[20px] p-3 text-right space-y-2 pressable cursor-pointer"
          >
            <span className="block text-sm text-slate-300">{item.label}</span>
            <span className="block text-lg font-black text-white tabular-nums">
              {item.done}<span className="text-sm font-medium text-slate-400"> من {item.target}{item.unit}</span>
            </span>
            <span className="block h-2 rounded-full bg-white/10 overflow-hidden">
              <span className={`block h-full rounded-full ${item.color}`} style={{ width: `${Math.min(100, (item.done / Math.max(1, item.target)) * 100)}%` }} />
            </span>
          </button>
        ))}
      </section>

      <button
        type="button"
        onClick={() => setActiveTab('CHALLENGES')}
        className="w-full min-h-[56px] px-4 rounded-[20px] bg-[#ffc94d] text-[#111a30] flex items-center gap-3 text-base font-bold pressable cursor-pointer"
      >
        <Trophy className="w-5 h-5" />
        <span className="flex-1 text-right">ساحة التحديات</span>
        <ChevronDown className="w-5 h-5 rotate-90" />
      </button>

      {weeklyPlan.isOverloaded && (
        <button
          type="button"
          onClick={() => setActiveTab('SCHEDULE')}
          className="w-full min-h-[48px] px-4 py-2.5 rounded-[20px] bg-rose-500/15 text-rose-100 flex items-center gap-2.5 text-sm font-bold text-right pressable cursor-pointer"
        >
          <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0" />
          <span>أسبوعك زايد {Math.round((weeklyPlan.unscheduledMinutes / 60) * 10) / 10} ساعة. خفّفه من المخطط.</span>
        </button>
      )}

      {/* 7. Today's Habits & Streaks (Apple Health Activity Cards) */}
      <section id="today-habits" className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Flame className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            </span>
            <h2 className="text-base font-bold text-white">
              عاداتك النهارده
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {habits.map(habit => {
            const todayStr = getCairoDateString();
            const isCompleted = habitLogs.some(l => l.habitId === habit.id && l.date === todayStr && l.status === 'COMPLETED')
              || habit.lastCompletedDate === todayStr;

            return (
              <button
                type="button"
                key={habit.id}
                onClick={() => handleToggleHabit(habit.id)}
                title={isCompleted ? 'اضغط لإلغاء الإنجاز والتراجع ↩️' : 'اضغط لتسجيل الإنجاز'}
                className={`apple-widget p-3.5 rounded-[22px] border text-right transition-all flex flex-col justify-between min-h-[110px] pressable cursor-pointer relative group ${
                  isCompleted
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-100 shadow-md'
                    : 'bg-[#1a1b22]/70 border-white/[0.08] text-white hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between w-full gap-2">
                  <span className="text-xs font-bold leading-snug line-clamp-2 text-white">{habit.title}</span>
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-transform ${
                    isCompleted ? 'bg-emerald-400 text-slate-950 scale-105' : 'border-[1.5px] border-white/25'
                  }`}>
                    {isCompleted && <CheckCircle2 className="w-4 h-4 stroke-[3]" />}
                  </div>
                </div>

                <div className="flex items-center justify-between w-full mt-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400 font-mono">
                    <Flame className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    <span>{habit.streakCount} أيام متواصلة</span>
                  </div>

                  {isCompleted && (
                    <span className="text-xs text-amber-300 font-bold bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/25 flex items-center gap-0.5 shadow-sm">
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>إلغاء</span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Urgent Approaching Quizzes Banner (Today, Tomorrow, or <= 3 days) */}
      {imminentQuizzes.length > 0 && (
        <section className="space-y-2.5">
          {imminentQuizzes.map(quiz => {
            const diff = getCalendarDaysDiff(quiz.quizDate, now);
            const attachedSessions = (quiz.lectureIds || [])
              .map(id => studySessions.find(s => s.id === id))
              .filter((s): s is StudySession => Boolean(s));
            const hasUnstudied = attachedSessions.some(s => !s.studyDone);

            return (
              <div 
                key={quiz.id}
                className="apple-card rounded-[24px] p-4 border border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent space-y-2.5 relative overflow-hidden shadow-xl"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs bg-amber-500/25 text-amber-300 border border-amber-500/40 font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 animate-pulse">
                        <AlertTriangle className="w-3 h-3 text-amber-400" />
                        {diff === 0 ? 'كويز اليوم! 🚨' : diff === 1 ? 'كويز غداً! ⚡' : `كويز بعد ${diff} أيام 📅`}
                      </span>
                      <span className="text-xs text-slate-300 bg-white/[0.08] px-2 py-0.5 rounded-md font-mono">
                        {quiz.subjectName}
                      </span>
                    </div>

                    <h3 className="text-sm sm:text-base font-black text-white leading-snug break-words">
                      {quiz.topic}
                    </h3>

                    {quiz.syllabusScope && (
                      <p className="text-xs text-slate-300 font-medium">نطاق المنهج: {quiz.syllabusScope}</p>
                    )}

                    {/* Covered Lectures Badges */}
                    {attachedSessions.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-xs text-slate-400 font-semibold">المحاضرات:</span>
                        {attachedSessions.map(sess => (
                          <span
                            key={sess.id}
                            className={`text-xs px-2 py-0.5 rounded-md border font-mono ${
                              sess.studyDone 
                                ? 'bg-emerald-950/60 border-emerald-700/40 text-emerald-300' 
                                : 'bg-amber-950/60 border-amber-700/40 text-amber-300 font-bold'
                            }`}
                          >
                            {sess.lectureNumber ? `م${sess.lectureNumber}` : sess.title} {sess.studyDone ? '✓' : '⚠️ لم تُدرس'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center sm:flex-col gap-2 shrink-0 self-end sm:self-start">
                    <button
                      type="button"
                      onClick={() => {
                        fireConfettiSuccess();
                        toggleQuizPrepared(quiz.id);
                        showToast(quiz.prepared ? 'تم التراجع عن الاستعداد للكويز' : 'كفو! تم تسجيل الاستعداد التام للكويز 🎯');
                      }}
                      className={`text-xs font-bold py-2 px-3 rounded-xl border flex items-center gap-1.5 transition-all pressable cursor-pointer shadow-sm ${
                        quiz.prepared
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-black'
                          : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border-amber-500/40'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{quiz.prepared ? 'مستعد ☑' : 'جاهز؟'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('UNIVERSITY')}
                      className="text-xs text-slate-400 hover:text-white underline px-1 py-0.5"
                    >
                      عرض في الجامعة
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Urgent Approaching Assignments Banner (Today, Tomorrow, or <= 3 days) */}
      {imminentAssignments.length > 0 && (
        <section className="space-y-2.5">
          {imminentAssignments.map(asgn => {
            const diff = getCalendarDaysDiff(asgn.deadline, now);
            return (
              <div 
                key={asgn.id}
                className="apple-card rounded-[24px] p-4 border border-teal-500/40 bg-gradient-to-r from-teal-500/15 via-emerald-500/10 to-transparent space-y-2.5 relative overflow-hidden shadow-xl"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs bg-teal-500/25 text-teal-300 border border-teal-500/40 font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1">
                        <CheckSquare className="w-3 h-3 text-teal-400" />
                        {diff === 0 ? 'تسليم تكليف اليوم! 🚨' : diff === 1 ? 'تسليم تكليف غداً! ⚡' : `تسليم تكليف بعد ${diff} أيام 📅`}
                      </span>
                      <span className="text-xs text-slate-300 bg-white/[0.08] px-2 py-0.5 rounded-md font-mono">
                        {asgn.subjectName}
                      </span>
                    </div>

                    <h3 className="text-sm sm:text-base font-black text-white leading-snug break-words">
                      {asgn.taskName}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={async () => {
                        await addTask(
                          `إنجاز تسليم: ${asgn.taskName} (${asgn.subjectName})`,
                          'P1_URGENT_IMPORTANT',
                          45,
                          todayStr
                        );
                        fireConfettiSuccess();
                        showToast(`تمت إضافة التكليف إلى أولويات اليوم بنجاح 📝`);
                      }}
                      className="text-xs font-bold bg-teal-500/20 hover:bg-teal-500/30 text-teal-200 border border-teal-500/40 px-3 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors active:scale-95"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ مهمة اليوم</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await toggleAssignmentCompleted(asgn.id);
                        fireConfettiSuccess();
                      }}
                      className={`text-xs font-bold px-3 py-1.5 rounded-xl border flex items-center gap-1.5 cursor-pointer transition-colors active:scale-95 ${
                        asgn.completed
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black'
                          : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{asgn.completed ? 'أُنجز ✓' : 'تم الحل'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 4. Postponement Intervention Alert (3-Miss Threshold) */}
      {activeBestNextAction?.isPostponementIntervention && (
        <div 
          onClick={() => setInterventionTask(activeBestNextAction.task)}
          className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-3.5 flex items-start justify-between gap-3 text-right shadow-sm cursor-pointer hover:bg-amber-500/15 transition-all"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="text-xs font-bold text-amber-200">تدخل ودي لإعادة جدولة الأولويات (3 تأجيلات متتالية)</h4>
              <p className="text-xs text-amber-300/90 leading-relaxed">
                {activeBestNextAction.interventionProposal}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2.5 py-1 rounded-xl shrink-0 cursor-pointer"
          >
            حل المشكلة
          </button>
        </div>
      )}

      {/* 5. Atomic Action: Read 2 Pages Card (Apple Glass Card) */}
      {currentReadingBook && (
        <section className="apple-card rounded-[22px] p-3.5 flex items-center justify-between shadow-md relative overflow-hidden border border-white/[0.08]">
          <div className="flex items-center gap-3.5 flex-1 min-w-0">
            {/* Book icon/cover */}
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/20 flex items-center justify-center text-emerald-400 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>

            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white">عادة صفحتين فقط</span>
                <span className="text-xs bg-emerald-500/10 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold border border-emerald-500/20">
                  +15 XP
                </span>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden max-w-[190px]">
                <div 
                  className="bg-emerald-400 h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.round((currentReadingBook.currentPage / Math.max(1, currentReadingBook.totalPages)) * 100))}%` }}
                />
              </div>

              <p className="text-xs text-[#8e8e93] font-mono truncate">
                صفحة <strong className="text-emerald-300">{currentReadingBook.currentPage}</strong> من {currentReadingBook.totalPages}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleReadTwoPages(currentReadingBook.resourceId)}
            className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs py-2 px-3.5 rounded-xl flex items-center gap-1.5 shadow-sm pressable cursor-pointer shrink-0"
          >
            <span>قرأت صفحتين</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* 3.1 Undo Accidental Completion Banner */}
      {lastCompletedTaskId && (() => {
        const justCompleted = tasks.find(t => t.id === lastCompletedTaskId);
        if (!justCompleted || justCompleted.status !== 'DONE') return null;
        return (
          <div className="bg-[#14151a]/95 border border-emerald-500/30 p-3 rounded-2xl flex items-center justify-between gap-2 shadow-lg backdrop-blur-xl animate-in slide-in-from-top duration-200">
            <div className="flex items-center gap-2 text-xs text-emerald-200 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">تم إنجاز: <strong>{justCompleted.title}</strong></span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await uncompleteTask(justCompleted.id);
                setLastCompletedTaskId(null);
              }}
              className="bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-bold text-xs px-3 py-1.5 rounded-xl flex items-center gap-1 shrink-0 pressable cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تراجع (إلغاء الإنجاز) ↩️</span>
            </button>
          </div>
        );
      })()}

      {/* 3.2 Undo Habit Completion Banner */}
      {lastCompletedHabitId && (() => {
        const h = habits.find(x => x.id === lastCompletedHabitId);
        const todayStr = getCairoDateString();
        const isDoneToday = habitLogs.some(l => l.habitId === lastCompletedHabitId && l.date === todayStr && l.status === 'COMPLETED')
          || (h && h.lastCompletedDate === todayStr);
        if (!h || !isDoneToday) return null;
        return (
          <div className="bg-[#14151a]/95 border border-emerald-500/30 p-3 rounded-2xl flex items-center justify-between gap-2 shadow-lg backdrop-blur-xl animate-in slide-in-from-top duration-200">
            <div className="flex items-center gap-2 text-xs text-emerald-200 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">تم تسجيل عادة: <strong>{h.title}</strong></span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await toggleHabitToday(h.id);
                setLastCompletedHabitId(null);
              }}
              className="bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-bold text-xs px-3 py-1.5 rounded-xl flex items-center gap-1 shrink-0 pressable cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تراجع (إلغاء الإنجاز) ↩️</span>
            </button>
          </div>
        );
      })()}

      {/* 3.3 Undo Read 2 Pages Banner */}
      {justReadBookId && (
        <div className="bg-[#14151a]/95 border border-teal-500/30 p-3 rounded-2xl flex items-center justify-between gap-2 shadow-lg backdrop-blur-xl animate-in slide-in-from-top duration-200">
          <div className="flex items-center gap-2 text-xs text-teal-200 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
            <span className="truncate">تم تسجيل قراءة صفحتين بنجاح (+15 XP)</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              await undoReadTwoPagesAction(justReadBookId);
              setJustReadBookId(null);
            }}
            className="bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 border border-teal-500/30 font-bold text-xs px-3 py-1.5 rounded-xl flex items-center gap-1 shrink-0 pressable cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>تراجع عن الصفحتين ↩️</span>
          </button>
        </div>
      )}

      {/* 5.5 Smart Academic & Study Proposals (Unreviewed Lectures & Approaching Exams) */}
      {(() => {
        // Find upcoming exams within 60 days
        const upcomingExams = universitySubjects
          .filter(s => s.examDate || s.midExamDate)
          .map(s => {
            const dateStr = s.examDate || s.midExamDate!;
            const daysLeft = Math.max(0, Math.round((new Date(dateStr).getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
            return { subject: s, dateStr, daysLeft };
          })
          .filter(e => e.daysLeft <= 60)
          .sort((a, b) => a.daysLeft - b.daysLeft);

        // Find lectures waiting for action
        const waitingLectures = studySessions
          .filter(s => {
            const isUnreviewed = s.studyDone && !s.reviseDone;
            const isMaterialReady = !s.studyDone && s.materialReady;
            const isUnstudied = !s.studyDone;
            const isUnsolved = s.reviseDone && !s.solveDone;
            return isUnreviewed || isMaterialReady || isUnstudied || isUnsolved;
          })
          .map(session => {
            const subj = universitySubjects.find(sub => sub.id === session.subjectId);
            let state: 'WAITING_REVISION' | 'MATERIAL_READY' | 'NEEDS_SOLVE' | 'UNSTUDIED' = 'UNSTUDIED';
            let label = 'لم تبدأ بعد ⏳';
            let badgeBg = 'bg-slate-800 text-slate-300 border-slate-700';

            if (session.studyDone && !session.reviseDone) {
              state = 'WAITING_REVISION';
              label = 'بانتظار المراجعة 🧠';
              badgeBg = 'bg-amber-500/15 text-amber-300 border-amber-500/30';
            } else if (!session.studyDone && session.materialReady) {
              state = 'MATERIAL_READY';
              label = 'الماتريال جاهزة للمذاكرة 📖';
              badgeBg = 'bg-sky-500/15 text-sky-300 border-sky-500/30';
            } else if (session.reviseDone && !session.solveDone) {
              state = 'NEEDS_SOLVE';
              label = 'تحتاج حل تمارين ✍️';
              badgeBg = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
            }

            return { session, subjectName: subj?.name || 'الجامعة', state, label, badgeBg };
          })
          // Prioritize: Waiting Revision > Material Ready > Needs Solve > Unstudied
          .sort((a, b) => {
            const order = { WAITING_REVISION: 1, MATERIAL_READY: 2, NEEDS_SOLVE: 3, UNSTUDIED: 4 };
            return order[a.state] - order[b.state];
          })
          .slice(0, 4);

        if (upcomingExams.length === 0 && waitingLectures.length === 0) {
          return null;
        }

        return (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                  <GraduationCap className="w-3.5 h-3.5" />
                </span>
                <h2 className="text-base font-bold text-white">
                  محاضرات مستنياك
                </h2>
              </div>
            </div>

            {/* Upcoming Exams Cards */}
            {upcomingExams.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                {upcomingExams.map(ex => (
                  <div
                    key={ex.subject.id}
                    className="p-3 rounded-2xl bg-gradient-to-r from-rose-950/40 to-slate-900 border border-rose-500/30 min-w-[240px] flex-1 shrink-0 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-rose-300 bg-rose-500/20 px-2 py-0.5 rounded-full border border-rose-500/30">
                        🚨 امتحان يقترب
                      </span>
                      <span className="text-xs font-mono font-black text-rose-400">
                        بعد {ex.daysLeft} يوم
                      </span>
                    </div>
                    <h4 className="text-xs sm:text-sm font-black text-white break-words leading-tight">{ex.subject.name}</h4>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-slate-400 font-mono">{ex.dateStr}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await addTask(
                            `مراجعة وحل نماذج لامتحان: ${ex.subject.name}`,
                            'P1_URGENT_IMPORTANT',
                            60,
                            todayStr
                          );
                          fireConfettiSuccess();
                          showToast(`تمت إضافة مهمة الاستعداد لامتحان ${ex.subject.name} إلى أولويات اليوم 🎯`);
                        }}
                        className="text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>إضافة كمهمة</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Waiting Lectures Cards */}
            {waitingLectures.length > 0 && (
              <div className="apple-card rounded-[24px] p-0 overflow-hidden divide-y divide-white/[0.06] border border-white/[0.08] shadow-lg">
                {waitingLectures.map(({ session, subjectName, state, label, badgeBg }) => (
                  <div
                    key={session.id}
                    className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-sky-200 bg-sky-950/70 px-2 py-0.5 rounded-md border border-sky-600/30">
                          {subjectName}
                        </span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${badgeBg}`}>
                          {label}
                        </span>
                      </div>
                      <h4 className="text-xs sm:text-sm font-bold text-white leading-snug break-words">{session.title}</h4>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-0.5 sm:pt-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const actionText = state === 'WAITING_REVISION' ? 'مراجعة' : (state === 'NEEDS_SOLVE' ? 'حل تمارين' : 'مذاكرة');
                          await addTask(
                            `${actionText}: ${session.title} (${subjectName})`,
                            state === 'WAITING_REVISION' ? 'P1_URGENT_IMPORTANT' : 'P2_IMPORTANT',
                            40,
                            todayStr,
                            undefined,
                            undefined,
                            session.id
                          );
                          fireConfettiSuccess();
                          showToast(`تمت إضافة "${actionText} ${session.title}" إلى مهامك اليوم بنجاح 📝`);
                        }}
                        className="text-xs font-bold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-400/30 px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors active:scale-95"
                        title="إضافة هذه المحاضرة كأولوية في قائمة مهام اليوم"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>مهمة اليوم</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const step = state === 'WAITING_REVISION' ? 'revise' : (state === 'NEEDS_SOLVE' ? 'solve' : 'study');
                          await toggleLectureStep(session.id, step);
                          fireConfettiSuccess();
                        }}
                        className="text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 px-3 py-1.5 rounded-xl flex items-center gap-1 cursor-pointer transition-colors active:scale-95"
                        title="تمت المذاكرة/المراجعة الآن"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>تمت الآن</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* 6. Top 3 Priorities Checklist (Apple Reminders Inset Grouped Card) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-lg bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Zap className="w-3.5 h-3.5 fill-sky-400 text-sky-400" />
            </span>
            <h2 className="text-base font-bold text-white">
              وبعد كده
            </h2>
          </div>
        </div>

        {/* Grouped Inset Card for Tasks */}
        <div className="apple-card rounded-[24px] p-0 overflow-hidden divide-y divide-white/[0.06] border border-white/[0.08] shadow-lg">
          {todayTasks.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#8e8e93]">
              مفيش مهام تانية النهارده.
            </div>
          ) : (
            todayTasks.map(task => (
              <div
                key={task.id}
                className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                  {/* Apple Reminders Circular Check Ring */}
                  <button
                    type="button"
                    onClick={() => handleCompleteTask(task.id)}
                    aria-label="إكمال المهمة"
                    className="w-6 h-6 rounded-full border-[1.5px] border-white/25 hover:border-sky-400 hover:bg-sky-400/15 flex items-center justify-center shrink-0 transition-all pressable cursor-pointer group active:scale-95"
                    title="اضغط للإنجاز"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>

                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="text-xs sm:text-sm font-semibold text-white leading-snug break-words">{task.title}</span>
                    {task.goalId && (() => {
                      const linkedGoal = goals.find(g => g.id === task.goalId);
                      if (!linkedGoal) return null;
                      return (
                        <span className="text-xs text-sky-300 font-medium flex items-center gap-1 mt-0.5 break-words">
                          <Target className="w-2.5 h-2.5 shrink-0 text-sky-400" />
                          <span className="line-clamp-1 leading-snug">{linkedGoal.title}</span>
                        </span>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-[#8e8e93] font-mono flex items-center gap-1 bg-white/[0.04] px-2 py-0.5 rounded-full border border-white/[0.06]">
                    <Clock className="w-3 h-3 text-[#8e8e93]" />
                    {task.estimatedMinutes}د
                  </span>
                  {task.postponementCount > 0 && (
                    <span className="text-xs text-amber-300 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded-full border border-amber-500/20">
                      أُجلت {task.postponementCount}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      if (task.id.startsWith('synth-')) {
                        setDismissedSynthIds(prev => [...prev, task.id]);
                        showToast('تم استبعاد هذا المقترح من أولويات اليوم ✕');
                      } else {
                        await deleteTask(task.id);
                      }
                    }}
                    className="p-1.5 rounded-xl text-[#8e8e93] hover:text-rose-400 hover:bg-rose-500/15 pressable cursor-pointer transition-colors"
                    title="حذف المهمة"
                    aria-label="حذف المهمة"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Collapsible Completed Tasks List for Easy Undo / Toggle */}
        {completedTasks.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowCompletedTasks(!showCompletedTasks)}
              className="text-xs font-bold text-[#8e8e93] hover:text-white flex items-center justify-between w-full py-2 px-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] transition-colors pressable cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>المهام المنجزة ({completedTasks.length}) — اضغط للإلغاء أو التراجع</span>
              </div>
              <ChevronDown className={`w-3.5 h-3.5 text-[#8e8e93] transition-transform ${showCompletedTasks ? 'rotate-180' : ''}`} />
            </button>

            {showCompletedTasks && (
              <div className="mt-2 apple-card rounded-[24px] p-0 overflow-hidden divide-y divide-white/[0.04] border border-white/[0.06] animate-in fade-in duration-200">
                {completedTasks.map(task => (
                  <div
                    key={task.id}
                    className="p-3 sm:p-3.5 flex items-center justify-between gap-3 text-[#8e8e93] hover:bg-white/[0.02]"
                  >
                    <button
                      type="button"
                      onClick={() => uncompleteTask(task.id)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-right pressable cursor-pointer group"
                      title="اضغط لإلغاء الإنجاز وإعادة المهمة كغير مكتملة"
                    >
                      <div className="w-6 h-6 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0 group-hover:bg-amber-500/20 group-hover:border-amber-400 group-hover:text-amber-300 transition-all">
                        <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
                      </div>
                      <span className="text-xs line-through text-[#8e8e93] group-hover:text-white break-words leading-snug">{task.title}</span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => uncompleteTask(task.id)}
                        className="text-xs font-bold text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-full flex items-center gap-1 pressable cursor-pointer shadow-sm"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>إلغاء الإنجاز ↩️</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTask(task.id)}
                        className="p-1.5 rounded-xl text-[#8e8e93] hover:text-rose-400 hover:bg-rose-500/15 pressable cursor-pointer transition-colors"
                        title="حذف المهمة"
                        aria-label="حذف المهمة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 6.5. Active Challenges Daily Checklist (Apple Inset Style) */}
      {activeChallenges.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center">
                <Trophy className="w-3.5 h-3.5" />
              </span>
              <h2 className="text-base font-bold text-white">
                مهام التحديات النشطة ({activeChallenges.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('CHALLENGES')}
              className="text-xs font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
            >
              <span>فتح التحديات</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-3">
            {activeChallenges.map(challenge => {
              const log = challengeLogs.find(l => l.challengeId === challenge.id && l.date === todayStr);
              const completedTaskIds = log?.completedTaskIds || [];
              const totalTasks = challenge.tasks.length;
              const isAllDone = totalTasks > 0 && completedTaskIds.length >= totalTasks;

              return (
                <div
                  key={challenge.id}
                  className="apple-card border border-white/[0.08] rounded-[24px] p-4 space-y-3 shadow-lg"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center text-base">
                        {challenge.trophyIcon || '🏆'}
                      </div>
                      <div>
                        <span className="text-xs font-bold text-white block">{challenge.title}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 inline-block mt-0.5">
                          اليوم {challenge.currentDay || 1}/{challenge.durationDays}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-mono text-[#8e8e93] bg-white/[0.04] px-2.5 py-1 rounded-full border border-white/[0.06]">
                      {completedTaskIds.length}/{totalTasks} منجز
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {challenge.tasks.map(task => {
                      const isDone = completedTaskIds.includes(task.id);
                      return (
                        <div
                          key={task.id}
                          onClick={() => toggleChallengeTaskToday(challenge.id, task.id)}
                          className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2.5 text-xs cursor-pointer select-none transition-all pressable ${
                            isDone
                              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                              : 'bg-white/[0.03] border-white/[0.06] hover:border-white/15 text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                              isDone ? 'bg-emerald-400 text-slate-950' : 'border-[1.5px] border-white/25 text-transparent'
                            }`}>
                              ✓
                            </span>
                            <span className={`truncate text-xs font-medium ${isDone ? 'line-through text-[#8e8e93]' : 'text-white'}`}>
                              {task.icon} {task.title}
                            </span>
                          </div>
                          <span className="text-xs font-mono text-[#8e8e93] shrink-0">{task.durationMinutes}د</span>
                        </div>
                      );
                    })}
                  </div>

                  {isAllDone && (
                    <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs font-bold text-center flex items-center justify-center gap-2">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>أتممت جميع مهام التحدي لهذا اليوم بنجاح 🎉</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3-Miss Gentle Intervention Modal */}
      {interventionTask && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="glass-panel border border-amber-500/40 rounded-3xl p-5 max-w-md w-full space-y-4 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setInterventionTask(null)}
              className="absolute top-4 left-4 p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">تدخل الـ 3 تأجيلات الودود 🛡️</h3>
                <p className="text-xs text-amber-400">تعديل مسار المهمة بدون أي شعور بالذنب</p>
              </div>
            </div>

            <div className="bg-slate-950/70 p-3 rounded-2xl border border-slate-800 space-y-1">
              <span className="text-xs text-slate-400 font-bold block">المهمة المتكرر تأجيلها:</span>
              <p className="text-xs font-black text-white">{interventionTask.title}</p>
              <span className="text-xs text-amber-400/90 font-mono">
                تم تأجيلها {interventionTask.postponementCount} مرات متتالية
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              لما مهمة تتأجل 3 مرات، ده معناه إنها ممكن تكون تقيلة أو محتاجة تفكيك أو توقيتها مش مناسب دلوقتي. اختار الحل الأنسب ليك:
            </p>

            <div className="space-y-2">
              {/* Option 1: Split Task */}
              <button
                type="button"
                onClick={async () => {
                  const halfMins = Math.max(15, Math.round((interventionTask.estimatedMinutes || 30) / 2));
                  await addTask(
                    `[1/2] ${interventionTask.title}`,
                    interventionTask.priority,
                    halfMins,
                    getCairoDateString(),
                    interventionTask.goalId,
                    interventionTask.skillId,
                    interventionTask.studySessionId
                  );
                  await addTask(
                    `[2/2] ${interventionTask.title}`,
                    interventionTask.priority,
                    halfMins,
                    getCairoTomorrowDateString(),
                    interventionTask.goalId,
                    interventionTask.skillId,
                    interventionTask.studySessionId
                  );
                  await deleteTask(interventionTask.id);
                  setInterventionTask(null);
                  showToast('تم تقسيم المهمة إلى خطوتين خفيفتين بنجاح! ✂️✨');
                }}
                className="w-full text-right p-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 transition-all flex items-start gap-3 cursor-pointer pressable"
              >
                <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 mt-0.5 text-sm">
                  ✂️
                </div>
                <div>
                  <h4 className="text-xs font-bold text-sky-200">تقسيم المهمة لخطوتين أصغر</h4>
                  <p className="text-xs text-slate-300">
                    هنقسمها لخطوتين خفيفتين (جزء النهاردة وجزء بكرة) لتسهيل البداية بدون مماطلة.
                  </p>
                </div>
              </button>

              {/* Option 2: Defer to Next Month / Next Week */}
              <button
                type="button"
                onClick={async () => {
                  const targetDate = interventionTask.dueDate && interventionTask.dueDate > '2026-11-01'
                    ? interventionTask.dueDate
                    : '2026-11-01';
                  await postponeTask(interventionTask.id, 'ترحيل للأولويات القادمة بعد الامتحانات', targetDate);
                  setInterventionTask(null);
                  showToast('تم ترحيل المهمة لموعدها بعد الميد (شهر نوفمبر) 🗓️');
                }}
                className="w-full text-right p-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 transition-all flex items-start gap-3 cursor-pointer pressable"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 text-sm">
                  🗓️
                </div>
                <div>
                  <h4 className="text-xs font-bold text-emerald-200">ترحيل المهمة لموعدها الصحيح (شهر 11 بعد الميد)</h4>
                  <p className="text-xs text-slate-300">
                    إزاحتها من جدول هذا الشهر ووضعها في أولويات شهر نوفمبر القادم.
                  </p>
                </div>
              </button>

              {/* Option 3: Safe Guilt-Free Dismissal */}
              <button
                type="button"
                onClick={async () => {
                  await deleteTask(interventionTask.id);
                  setInterventionTask(null);
                  showToast('تم استبعاد المهمة بأمان وبدون أي عقوبات XP لتفريغ ذهنك 🍃');
                }}
                className="w-full text-right p-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 transition-all flex items-start gap-3 cursor-pointer pressable"
              >
                <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 mt-0.5 text-sm">
                  🗑️
                </div>
                <div>
                  <h4 className="text-xs font-bold text-rose-200">استبعاد المهمة تماماً بدون تأنيب ضمير</h4>
                  <p className="text-xs text-slate-300">
                    حذف المهمة من المهام النشطة نهائياً بدون أي خصم XP أو تأثير سلبي على رتبتك.
                  </p>
                </div>
              </button>
            </div>

            <div className="pt-1 flex items-center justify-between">
              <button
                type="button"
                onClick={async () => {
                  await postponeTask(interventionTask.id);
                  setInterventionTask(null);
                }}
                className="text-xs text-slate-400 hover:text-slate-200 underline cursor-pointer"
              >
                تأجيل ليوم الغد فقط
              </button>

              <button
                type="button"
                onClick={() => setInterventionTask(null)}
                className="py-1.5 px-3 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 hover:bg-slate-700 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Sync Modal */}
      <CloudSyncModal 
        isOpen={isSyncModalOpen} 
        onClose={() => setIsSyncModalOpen(false)} 
      />
    </div>
  );
};
