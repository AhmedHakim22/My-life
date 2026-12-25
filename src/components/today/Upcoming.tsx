import React from 'react';
import { useAppStore } from '../../stores/appStore';
import { getCalendarDaysDiff } from '../../engines/recommender';
import { nextLectureStep, type LectureStep } from '../../engines/dayPlan';
import { inDays, isSubjectFinished, nextExam } from '../../engines/exams';
import { getCairoDateString } from '../../lib/dateUtils';
import { fireConfettiSuccess } from '../../lib/confetti';
import type { StudySession } from '../../types';
import { Fold, Heading, Row } from './rows';

const STEP: Record<LectureStep, { note: string; verb: string }> = {
  revise: { note: 'محتاجة مراجعة', verb: 'مراجعة' },
  study: { note: 'لسه ما اتذاكرتش', verb: 'مذاكرة' },
  solve: { note: 'محتاجة حل', verb: 'حل تمارين' }
};

const waitingOrder = (s: StudySession): number => {
  const step = nextLectureStep(s);
  return step === 'revise' ? 0 : step === 'study' ? (s.materialReady ? 1 : 3) : 2;
};

/** Quizzes, assignments and exams that are close, and lectures that wait for a next step. */
export const Upcoming: React.FC<{ now: Date }> = ({ now }) => {
  const {
    academicQuizzes, academicAssignments, universitySubjects, studySessions,
    toggleQuizPrepared, toggleAssignmentCompleted, toggleLectureStep, addTask, showToast
  } = useAppStore();
  const today = getCairoDateString(now);
  const soon = (date: string | undefined, limit: number) => {
    const days = getCalendarDaysDiff(date ?? '', now);
    return days >= 0 && days <= limit;
  };
  const add = async (title: string, priority: 'P1_URGENT_IMPORTANT' | 'P2_IMPORTANT', minutes: number, sessionId?: string) => {
    await addTask(title, priority, minutes, today, undefined, undefined, sessionId);
    showToast('اتضافت ليومك');
  };

  const dated = [
    ...academicQuizzes
      .filter(q => !(q.prepared && q.attended) && soon(q.quizDate, 3))
      .map(q => {
        const unread = (q.lectureIds ?? []).filter(id => studySessions.some(s => s.id === id && !s.studyDone)).length;
        const days = getCalendarDaysDiff(q.quizDate, now);
        return {
          key: q.id,
          days,
          row: (
            <Row
              title={`كويز: ${q.topic}`}
              note={[
                inDays(days), q.subjectName, q.syllabusScope,
                q.prepared ? 'إنت جاهز' : unread > 0 ? `فيه ${unread === 1 ? 'محاضرة' : unread === 2 ? 'محاضرتين' : `${unread} محاضرات`} لسه` : ''
              ].filter(Boolean).join('، ')}
              done={q.prepared}
              onTap={() => {
                if (!q.prepared) fireConfettiSuccess();
                void toggleQuizPrepared(q.id);
              }}
            />
          )
        };
      }),
    ...academicAssignments
      .filter(a => !a.submitted && soon(a.deadline, 3))
      .map(a => {
        const days = getCalendarDaysDiff(a.deadline, now);
        return {
          key: a.id,
          days,
          row: (
            <Row
              title={`واجب: ${a.taskName}`}
              note={[inDays(days), a.subjectName, a.completed ? 'اتحل، فاضل تسليمه' : ''].filter(Boolean).join('، ')}
              done={a.completed}
              onTap={() => {
                if (!a.completed) fireConfettiSuccess();
                void toggleAssignmentCompleted(a.id);
              }}
              onAdd={a.completed ? undefined : () => void add(`إنجاز تسليم: ${a.taskName} (${a.subjectName})`, 'P1_URGENT_IMPORTANT', 45)}
            />
          )
        };
      }),
    ...universitySubjects
      .flatMap(subject => {
        const exam = nextExam(subject, now);
        return exam && exam.days <= 60 ? [{ subject, days: exam.days }] : [];
      })
      .map(({ subject, days }) => {
        return {
          key: `exam-${subject.id}`,
          days,
          row: (
            <Row
              title={`امتحان ${subject.name}`}
              note={[inDays(days), subject.scheduleDescription].filter(Boolean).join('، ')}
              onTap={() => useAppStore.getState().setActiveTab('UNIVERSITY')}
              onAdd={() => void add(`مراجعة وحل نماذج لامتحان: ${subject.name}`, 'P1_URGENT_IMPORTANT', 60)}
            />
          )
        };
      })
  ].sort((a, b) => a.days - b.days);

  const subjectOf = (s: StudySession) => universitySubjects.find(u => u.id === s.subjectId);
  const examIn = (s: StudySession) => nextExam(subjectOf(s), now)?.days ?? 999;
  const waiting = studySessions
    .filter(s => !(s.studyDone && s.reviseDone && s.solveDone) && !isSubjectFinished(subjectOf(s), now))
    .sort((a, b) => examIn(a) - examIn(b) || waitingOrder(a) - waitingOrder(b));

  return (
    <>
      {dated.length > 0 && (
        <section className="space-y-2" aria-label="مواعيد قريبة">
          <Heading>مواعيد قريبة</Heading>
          {dated.slice(0, 4).map(d => <React.Fragment key={d.key}>{d.row}</React.Fragment>)}
          {dated.length > 4 && (
            <Fold title="باقي المواعيد" side={String(dated.length - 4)}>
              {dated.slice(4).map(d => <React.Fragment key={d.key}>{d.row}</React.Fragment>)}
            </Fold>
          )}
        </section>
      )}
      {waiting.length > 0 && (
        <Fold title="محاضرات مستنياك" side={String(waiting.length)}>
          {waiting.slice(0, 4).map(s => {
            const step = nextLectureStep(s);
            const subject = subjectOf(s)?.name ?? 'الجامعة';
            return (
              <Row
                key={s.id}
                title={s.title}
                note={`${subject}، ${STEP[step].note}`}
                done={false}
                onTap={() => {
                  fireConfettiSuccess();
                  void toggleLectureStep(s.id, step);
                }}
                onAdd={() => void add(`${STEP[step].verb}: ${s.title} (${subject})`, step === 'revise' ? 'P1_URGENT_IMPORTANT' : 'P2_IMPORTANT', 40, s.id)}
              />
            );
          })}
          <button type="button" onClick={() => useAppStore.getState().setActiveTab('UNIVERSITY')} className="arena-btn arena-btn-line w-full">
            افتح الجامعة
          </button>
        </Fold>
      )}
    </>
  );
};
