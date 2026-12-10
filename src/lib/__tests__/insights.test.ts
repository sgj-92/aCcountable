import { describe, expect, it } from '@jest/globals';

import { buildInsights, type InsightInput } from '../insights';
import { balanceWeek } from '../weekly';

// Mon 16 – Sun 22 Nov 2026; today is Wed 18, 600 over today's 2,000.
const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
const input = (spread: boolean): InsightInput => {
  const week = balanceWeek(
    dates.map((date, i) => ({ date, target: 2000, eaten: i === 0 ? 2800 : i < 3 ? 2000 : 0, logged: i < 3 })),
    '2026-11-18',
    { bmr: 1500, spread },
  );
  return {
    today: '2026-11-18',
    todayTarget: week.days[2].adjusted,
    eatenToday: week.days[2].adjusted + 600,
    week,
    goal: 'lose',
    goalRate: 0.5,
    pace: 'on-track',
    rate: -0.5,
    lastWeighIn: '2026-11-18',
    unconfirmed: [],
    hasWhoopHistory: false,
    hasSessions: true,
  };
};

describe('insights when going over', () => {
  it('says nothing about it when adherence-neutral (the default)', () => {
    const ids = buildInsights(input(false)).map((i) => i.id);
    expect(ids).not.toContain('over-today');
    expect(ids).not.toContain('week-over');
    expect(ids).not.toContain('week-balancing');
  });

  it('explains the spreading when balancing the week, as information rather than an alert', () => {
    const out = buildInsights(input(true));
    const over = out.find((i) => i.id === 'over-today');
    expect(over?.level).toBe('info');
    expect(out.some((i) => i.level === 'alert')).toBe(false);
  });
});
