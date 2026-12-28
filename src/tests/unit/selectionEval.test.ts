import { describe, expect, it } from 'vitest';
import { scoreSelection, type NeedCase } from '../../library/selectionEval';

const cases: NeedCase[] = [
  { template: 't', need: 'a', expect: 'section.one' },
  { template: 't', need: 'b', expect: 'section.two' },
  { template: 't', need: 'c', expect: 'section.three' },
];

describe('selection eval scorer', () => {
  it('counts exact matches and reports misses with what was picked', () => {
    const score = scoreSelection(cases, [
      { need: 'a', id: 'section.one' },
      { need: 'b', id: 'section.wrong' },
      { need: 'c', id: 'section.three' },
    ]);
    expect(score.correct).toBe(2);
    expect(score.accuracy).toBeCloseTo(2 / 3);
    expect(score.misses).toEqual([{ need: 'b', expected: 'section.two', picked: 'section.wrong' }]);
  });

  it('counts a missing pick as a miss, so an incomplete run cannot score well', () => {
    const score = scoreSelection(cases, [{ need: 'a', id: 'section.one' }]);
    expect(score.correct).toBe(1);
    expect(score.misses.map((miss) => miss.picked)).toEqual([null, null]);
  });

  it('rejects duplicate needs, duplicate picks and picks for unknown needs', () => {
    expect(() => scoreSelection([...cases, cases[0]], [])).toThrow(/Duplicate need/);
    expect(() => scoreSelection(cases, [{ need: 'a', id: 'x' }, { need: 'a', id: 'y' }])).toThrow(/Duplicate pick/);
    expect(() => scoreSelection(cases, [{ need: 'zzz', id: 'x' }])).toThrow(/unknown need/);
  });
});
