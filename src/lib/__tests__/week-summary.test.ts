import { describe, expect, it } from '@jest/globals';

import { weekSummary } from '../week-summary';
import { balanceWeek } from '../weekly';

// Mon 16 – Sun 22 Nov 2026; today is Thu 19.
const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
const week = (eaten: number[], target = 2000, spread = true) =>
  balanceWeek(
    dates.map((date, i) => ({ date, target, eaten: eaten[i] ?? 0, logged: (eaten[i] ?? 0) > 0 })),
    '2026-11-19',
    { bmr: 1500, spread },
  );

describe('weekSummary, adherence-neutral (the default)', () => {
  const neutral = (eaten: number[]) => week(eaten, 2000, false);

  it('leaves the days left at their own targets after a day over', () => {
    const b = neutral([2600, 2000, 2000]);
    expect(b.balancing).toBe(false);
    expect(b.carried).toBe(600);
    expect(b.days.every((d) => d.adjustment === 0 && d.adjusted === 2000)).toBe(true);
  });

  it('reports the balance in a neutral tone, over or under alike', () => {
    const over = weekSummary(neutral([2600, 2000, 2000]));
    expect(over.tone).toBe('info');
    expect(over.head).toBe('Week +600 vs target');
    expect(over.tail).toBe('· +200 a day on average');
    const under = weekSummary(neutral([1400, 2000, 2000]));
    expect(under.tone).toBe('info');
    expect(under.head).toBe('Week −600 vs target');
  });

  it('never warns, however far over', () => {
    const s = weekSummary(neutral([3500, 3500, 3500]));
    expect(s.tone).toBe('info');
    expect(s.head).toBe('Week +4,500 vs target');
  });

  it('says on budget when the average is within 50 a day', () => {
    expect(weekSummary(neutral([2100, 1960, 2000])).head).toBe('Week on budget');
  });
});

describe('weekSummary, balancing the week', () => {
  it('says on budget when the finished days hit their targets', () => {
    const s = weekSummary(week([2000, 2000, 2000]));
    expect(s.tone).toBe('good');
    expect(s.head).toBe('Week on budget');
  });

  it('spreads an overshoot over today and the days left', () => {
    const s = weekSummary(week([2400, 2000, 2000]));
    expect(s.tone).toBe('info');
    expect(s.head).toBe('Week 400 over so far');
    expect(s.tail).toBe('· Thu–Sun −100 a day');
  });

  it('warns when the rest of the week cannot absorb it', () => {
    const s = weekSummary(week([3500, 3500, 3500]));
    expect(s.tone).toBe('warn');
    expect(s.head).toMatch(/^Week [\d,]+ over$/);
    expect(s.tail).toContain('Thu–Sun −400 a day');
  });

  it('gives a little back after an under day', () => {
    const s = weekSummary(week([1600, 2000, 2000]));
    expect(s.tone).toBe('good');
    expect(s.head).toBe('Week 400 under so far');
    expect(s.tail).toBe('· Thu–Sun +100 a day');
  });
});
