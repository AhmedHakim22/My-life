import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adhkarAt, type PrayerMoments } from '../../arena/adhkar';
import { getCairoPrayerTimes } from '../prayer';

const at = (time: string) => new Date(`2027-01-05T${time}:00+02:00`);
const prayers: PrayerMoments = { fajr: at('05:20'), dhuhr: at('12:00'), asr: at('14:55'), maghrib: at('17:10'), isha: at('18:32') };
const slot = (time: string, friday = false) => adhkarAt(at(time), prayers, friday)?.slot ?? null;

describe('Adhkar banner', () => {
  it('shows each one in its time only', () => {
    expect([slot('05:19'), slot('05:20'), slot('11:44'), slot('11:45'), slot('14:54'), slot('14:55'), slot('18:31'), slot('18:32')])
      .toEqual([null, 'MORNING', 'MORNING', null, null, 'EVENING', 'EVENING', null]);
  });

  it('adds salawat on Friday from Fajr to Maghrib', () => {
    expect([slot('12:30', true), slot('04:00', true), slot('20:00', true)]).toEqual(['FRIDAY', null, null]);
    expect(adhkarAt(at('09:00'), prayers, true)!.items[0].id).toBe('salawat');
    expect(adhkarAt(at('17:30'), prayers, true)!.items.some(d => d.id === 'salawat')).toBe(false);
    expect(adhkarAt(at('09:00'), prayers, false)!.items.some(d => d.id === 'salawat')).toBe(false);
  });

  it('has the essentials, then four, in both times', () => {
    for (const time of ['09:00', '16:00']) {
      const ids = adhkarAt(at(time), prayers, false)!.items.map(d => d.id);
      expect(ids.slice(0, 4)).toEqual(['kursi', 'ikhlas', 'falaq', 'nas']);
      expect(ids).toHaveLength(8);
    }
  });

  it('keeps every text exactly as it was checked against its source', () => {
    const checked = readFileSync('docs/research/ADHKAR.md', 'utf8');
    const all = ['09:00', '16:00'].flatMap(t => { const s = adhkarAt(at(t), prayers, true)!; return [s.line, ...s.items.map(d => d.text)]; });
    for (const text of all) expect(checked).toContain(`'${text.replaceAll('\n', '\\n')}'`);
  });

  it('gets real prayer times in order', () => {
    const p = getCairoPrayerTimes(new Date('2027-07-05T09:00:00Z'));
    const order = [p.fajr, p.dhuhr, p.asr, p.maghrib, p.isha].map(x => x.time.getTime());
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
