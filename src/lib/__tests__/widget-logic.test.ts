import { describe, expect, it, jest } from '@jest/globals';

import type { TrainingSession } from '../api';
import type { PlanSession } from '../training-plan-logic';
import { litres } from '../water';
import { planDayLabel, trainingLines } from '../widget-logic';

jest.mock('../supabase', () => ({ supabase: {} }));

describe('widget: today view', () => {
  it('counts the plan day', () => {
    expect(planDayLabel('2026-12-07', 12, '2026-12-25')).toBe('Week 3 of 12 · Day 19');
    expect(planDayLabel('2026-12-07', 12, '2026-12-07')).toBe('Week 1 of 12 · Day 1');
    expect(planDayLabel('2026-12-07', 1, '2026-12-14')).toBeNull();
    expect(planDayLabel('2026-12-07', 12, '2026-12-06')).toBeNull();
  });

  it('lists training done, then planned', () => {
    const s = { id: 's', date: '2026-12-25', activity: 'padel', duration_min: 90, start_time: '18:00:00' } as unknown as TrainingSession;
    const p = [
      { date: '2026-12-25', title: 'Lower-body strength', duration_min: 45, status: 'planned' },
      { date: '2026-12-25', title: 'Easy run', duration_min: 30, status: 'done' },
      { date: '2026-12-26', title: 'Tomorrow', duration_min: 30, status: 'planned' },
    ] as unknown as PlanSession[];
    const lines = trainingLines([s], p, '2026-12-25');
    expect(lines[0]).toMatch(/^Padel · 18:00 · done$/);
    expect(lines.slice(1)).toEqual(['Lower-body strength · 45′']);
    expect(trainingLines([], [], '2026-12-25')).toEqual([]);
  });

  it('writes water amounts', () => {
    expect(litres(750)).toBe('750 ml');
    expect(litres(1250)).toBe('1.25 L');
    expect(litres(2500)).toBe('2.5 L');
  });
});
