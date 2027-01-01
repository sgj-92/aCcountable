import { describe, expect, it, jest } from '@jest/globals';

import { buildJourney, journeySummary, type JourneyInput } from '../journey-logic';
import { officialOnly, weightTrend } from '../weight';

jest.mock('../supabase', () => ({ supabase: {} }));

const base: JourneyInput = {
  today: '2026-12-30',
  weighIns: [],
  training: [],
  checkins: [],
  reviews: [],
  eaten: {},
  targets: {},
  closed: [],
  dayTypes: {},
  plan: null,
};

describe('habit-only weigh-ins', () => {
  const weighIns = [
    { date: '2026-12-26', weight_kg: 90 },
    { date: '2026-12-28', weight_kg: 92.5, official: false },
    { date: '2026-12-29', weight_kg: 89.6, official: true },
  ];

  it('are left out of the trend', () => {
    const trend = weightTrend(weighIns);
    expect(trend.map((p) => p.date)).toEqual(['2026-12-26', '2026-12-29']);
    expect(officialOnly(weighIns)).toHaveLength(2);
  });

  it('show on their Journey day, but not in changes, the start or milestones', () => {
    const input: JourneyInput = {
      ...base,
      weighIns: [
        { date: '2026-12-25', weight: 95, official: false },
        { date: '2026-12-26', weight: 90 },
        { date: '2026-12-28', weight: 86, official: false },
        { date: '2026-12-29', weight: 89.4, official: true },
      ],
    };
    const items = buildJourney(input);
    const day = (d: string) => items.find((i) => i.kind === 'day' && i.day.date === d);
    const d28 = day('2026-12-28');
    expect(d28?.kind === 'day' && [d28.day.weight, d28.day.weightHabit, d28.day.weightChange]).toEqual([86, true, null]);
    const d29 = day('2026-12-29');
    expect(d29?.kind === 'day' && [d29.day.weightChange, d29.day.weightHabit]).toEqual([-0.6, undefined]);
    expect(items.find((i) => i.kind === 'start')).toMatchObject({ weight: 90 });
    expect(items.some((i) => i.kind === 'milestone')).toBe(false);
    expect(journeySummary(input, items)).toMatchObject({ first: 90, now: 89.4, change: -0.6 });
  });
});
