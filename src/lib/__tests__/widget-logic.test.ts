import { describe, expect, it, jest } from '@jest/globals';

import type { TrainingSession } from '../api';
import type { PlanSession } from '../training-plan-logic';
import { litres } from '../water';
import { applyWidgetTicks, checklistForWidget, planDayLabel, trainingLines, widgetTicks } from '../widget-logic';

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

describe('widget: checklist', () => {
  const item = (id: string, cadence: 'daily' | 'days' | 'weekly', done: boolean, period = '2026-12-25') => ({
    coachId: 'jay',
    coachName: 'Jay',
    list: 'jay:coach',
    item: { id, title: id.toUpperCase(), cadence },
    period,
    done,
    ref: `acc:check:jay:${id}:${period}`,
  });

  it('lists daily items before weekly ones', () => {
    expect(checklistForWidget([item('w', 'weekly', false, '2026-12-21'), item('a', 'daily', true), item('s', 'days', false)]).map((i) => [i.t, i.d])).toEqual([
      ['A', true],
      ['S', false],
      ['W', false],
    ]);
  });

  it('reads ticks made on the widget, keeping the last for each item', () => {
    const ops = ['acc:check:jay:a:2026-12-25|1', 'acc:check:jay:b:2026-12-25|1', 'acc:check:jay:a:2026-12-25|0', 'junk', 'acc:check:bad|1'];
    expect(widgetTicks(ops)).toEqual([
      { coachId: 'jay', itemId: 'a', period: '2026-12-25', done: false, ref: 'acc:check:jay:a:2026-12-25' },
      { coachId: 'jay', itemId: 'b', period: '2026-12-25', done: true, ref: 'acc:check:jay:b:2026-12-25' },
    ]);
    expect(applyWidgetTicks([{ k: 'acc:check:jay:b:2026-12-25', t: 'B', d: false }], ops)).toEqual([{ k: 'acc:check:jay:b:2026-12-25', t: 'B', d: true }]);
  });
});
