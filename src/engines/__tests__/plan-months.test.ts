import { describe, expect, it } from 'vitest';
import { goalInMonth, initialPlanMonth } from '../planMonths';

describe('plan months', () => {
  it('never shows a 2027 goal under the same month of 2026', () => {
    const goal = { refId: 'M11-AI', targetDate: '2027-11-30' };
    expect(goalInMonth(goal, '2027-11')).toBe(true);
    expect(goalInMonth(goal, '2026-11')).toBe(false);
    expect(goalInMonth({ refId: 'M11-AI' }, '2026-11')).toBe(false);
    expect(goalInMonth({ refId: 'M11-AI' }, '2027-11')).toBe(true);
  });

  it('keeps archived 2026 goals under 2026 only', () => {
    const goal = { refId: 'B26-M12-AI', targetDate: '2026-12-31', startDate: '2026-12-01' };
    expect(goalInMonth(goal, '2026-12')).toBe(true);
    expect(goalInMonth(goal, '2027-12')).toBe(false);
  });

  it('opens on January 2027 until the plan starts', () => {
    expect(initialPlanMonth(new Date(2026, 11, 24))).toBe('2027-01');
    expect(initialPlanMonth(new Date(2027, 4, 2))).toBe('2027-05');
    expect(initialPlanMonth(new Date(2028, 0, 1))).toBe('2027-12');
  });
});
