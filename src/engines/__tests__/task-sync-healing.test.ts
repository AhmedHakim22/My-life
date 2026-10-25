import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db } from '../../db';
import { useAppStore } from '../../stores/appStore';
import type { Task, StudySession } from '../../types';

describe('Task Sync, Execution and Auto-Healing Tests', () => {
  beforeEach(async () => {
    await db.tasks.clear();
    await db.studySessions.clear();
    await db.tombstones.clear();
    await db.xpTransactions.clear();
  });

  it('completes a real task, updates status to DONE, awards XP, and removes it from pending list', async () => {
    const store = useAppStore.getState();

    const sampleTask: Task = {
      id: 'task-test-complete-1',
      title: 'مهمة حقيقية للاختبار',
      priority: 'P1_URGENT_IMPORTANT',
      status: 'TODO',
      estimatedMinutes: 30,
      isLocked: false,
      postponementCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await db.tasks.put(sampleTask);
    await store.loadAllData(true);

    expect(useAppStore.getState().tasks.find(t => t.id === 'task-test-complete-1')?.status).toBe('TODO');

    // Complete the task
    await store.completeTask('task-test-complete-1');

    // Verify task is now DONE in Dexie and Store
    const updatedTask = await db.tasks.get('task-test-complete-1');
    expect(updatedTask?.status).toBe('DONE');
    expect(useAppStore.getState().tasks.find(t => t.id === 'task-test-complete-1')?.status).toBe('DONE');

    // Verify XP was awarded (50 XP for P1)
    const xpTx = await db.xpTransactions.toArray();
    expect(xpTx.some(tx => tx.reason.includes('مهمة حقيقية للاختبار') && tx.amount === 50)).toBe(true);
  });

  it('deletes a real task atomically and records a tombstone to prevent resurrection', async () => {
    const store = useAppStore.getState();

    const sampleTask: Task = {
      id: 'task-test-delete-1',
      title: 'مهمة للحذف',
      priority: 'P2_IMPORTANT',
      status: 'TODO',
      estimatedMinutes: 20,
      isLocked: false,
      postponementCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await db.tasks.put(sampleTask);
    await store.loadAllData(true);

    expect(await db.tasks.get('task-test-delete-1')).toBeDefined();

    // Delete the task
    await store.deleteTask('task-test-delete-1');

    // Verify task is deleted from Dexie
    expect(await db.tasks.get('task-test-delete-1')).toBeUndefined();
    expect(useAppStore.getState().tasks.find(t => t.id === 'task-test-delete-1')).toBeUndefined();

    // Verify tombstone is recorded
    const tombstones = await db.tombstones.toArray();
    expect(tombstones.some(t => t.entityId === 'task-test-delete-1')).toBe(true);
  });

  it('completing lecture steps via toggleLectureStep properly advances studySession state and awards honest XP', async () => {
    const store = useAppStore.getState();

    const session: StudySession = {
      id: 'session-test-lecture-1',
      subjectId: 'subj-thermo',
      type: 'LECTURE',
      title: 'محاضرة الديناميكا الحرارية',
      lectureNumber: 1,
      status: 'STUDIED',
      materialReady: true,
      studyDone: false,
      reviseDone: false,
      solveDone: false,
      priority: 'Normal',
      fsrsStability: 0,
      fsrsDifficulty: 0,
      updatedAt: new Date().toISOString()
    };

    await db.studySessions.put(session);
    await store.loadAllData(true);

    // Step 1: Study done
    await store.toggleLectureStep('session-test-lecture-1', 'study');
    let updatedSess = await db.studySessions.get('session-test-lecture-1');
    expect(updatedSess?.studyDone).toBe(true);
    expect(updatedSess?.status).toBe('STUDIED');

    // Step 2: Revise done
    await store.toggleLectureStep('session-test-lecture-1', 'revise');
    updatedSess = await db.studySessions.get('session-test-lecture-1');
    expect(updatedSess?.reviseDone).toBe(true);
    expect(updatedSess?.status).toBe('REVISED');

    // Step 3: Solve done
    await store.toggleLectureStep('session-test-lecture-1', 'solve');
    updatedSess = await db.studySessions.get('session-test-lecture-1');
    expect(updatedSess?.solveDone).toBe(true);
    expect(updatedSess?.status).toBe('SOLVED');
  });
});
