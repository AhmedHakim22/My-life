import { describe, expect, it } from 'vitest';
import { FRAMES, frameOf } from '../../arena/frames';
import { weekStandings } from '../../arena/WeekRanking';

describe('Arena frames', () => {
  it('starts plain, changes exactly on its day, and ends at the top', () => {
    expect(frameOf(0)).toMatchObject({ frame: { id: 'plain' }, next: { id: 'bronze' } });
    for (const [i, f] of FRAMES.entries()) {
      expect(frameOf(f.days).frame.id).toBe(f.id);
      if (i) expect(frameOf(f.days - 1).frame.id).toBe(FRAMES[i - 1].id);
    }
    expect(frameOf(5000)).toMatchObject({ frame: { id: 'legend' }, next: null });
  });

  it('gets further apart on the way up', () => {
    const gaps = FRAMES.slice(1).map((f, i) => f.days - FRAMES[i].days);
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
  });
});

describe('Weekly ranking', () => {
  const person = (name: string, week: number) => ({ name, avatar: 'owl', days: 0, week });
  it('puts the most points first, shares a place when equal, and leaves out who has not started', () => {
    const rows = weekStandings({ people: { a: person('أ', 40), b: person('ب', 90), c: person('ج', 40), d: person('د', 0), e: person('هـ', 10) } });
    expect(rows.map(r => [r.id, r.rank])).toEqual([['b', 1], ['a', 2], ['c', 2], ['e', 4]]);
  });
});
