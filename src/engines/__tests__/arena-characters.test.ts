import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../arena/characters';

const files = Object.entries(import.meta.glob<string>('../../arena/characters/*.svg', { eager: true, query: '?raw', import: 'default' }));

describe('arena characters', () => {
  it('has one picture for each character and no extra ones', () => {
    expect(files.map(([path]) => path.split('/').pop()!.replace('.svg', '')).sort()).toEqual(CHARACTERS.map(c => c.id).sort());
  });
  it('keeps ids short enough for the database', () => {
    for (const { id } of CHARACTERS) expect(id).toMatch(/^[a-z]{1,8}$/);
  });
  it('keeps the first eight, which people may already have picked', () => {
    expect(CHARACTERS.map(c => c.id)).toEqual(expect.arrayContaining(['fox', 'panda', 'lion', 'wolf', 'cat', 'owl', 'bear', 'rabbit']));
  });
  it('allows only plain shapes in the pictures', () => {
    for (const [, svg] of files) {
      expect(svg.match(/<[a-z]+/gi)!.filter(tag => !/^<(svg|title|path|ellipse|circle|rect|g)$/.test(tag))).toEqual([]);
      expect(svg).not.toMatch(/\son\w+=|href|url\(/i);
    }
  });
});
