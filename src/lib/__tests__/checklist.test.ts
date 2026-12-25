import { describe, expect, it } from '@jest/globals';

import { cadenceLabel, checklistRef, checklistSummary, dayChecklist, daysPerWeek, periodFor, weekDates, type CoachChecklist } from '../checklist-logic';

const list: CoachChecklist = {
  owner_id: 'me',
  coach_id: 'jay',
  expectations: 'Log everything by 9pm',
  coach_name: 'Jay',
  updated_at: '2026-12-25T08:00:00Z',
  items: [
    { id: 'w', title: 'Weigh in twice', cadence: 'weekly' },
    { id: 's', title: '10k steps', cadence: 'daily' },
    { id: 'p', title: 'Hit protein', cadence: 'daily' },
  ],
};

describe('coach checklist', () => {
  it('ticks daily items by day and weekly ones by week', () => {
    expect(periodFor('daily', '2026-12-25')).toBe('2026-12-25');
    expect(periodFor('weekly', '2026-12-25')).toBe('2026-12-21'); // Friday → Monday
    const ticks = [
      { coach_id: 'jay', item_id: 's', period: '2026-12-24' }, // yesterday's steps
      { coach_id: 'jay', item_id: 'p', period: '2026-12-25' },
      { coach_id: 'jay', item_id: 'w', period: '2026-12-21' },
    ];
    const day = dayChecklist([list], ticks, '2026-12-25');
    expect(day.map((d) => [d.item.id, d.done])).toEqual([
      ['s', false],
      ['p', true],
      ['w', true],
    ]);
    expect(day[2].ref).toBe(checklistRef('jay', 'w', '2026-12-21'));
    expect(checklistSummary(day)).toBe('1 of 2 today · 1 of 1 this week');
    // Next Monday: a new week, so the weekly item is open again.
    expect(dayChecklist([list], ticks, '2026-12-28').find((d) => d.item.id === 'w')?.done).toBe(false);
  });

  it('summarises only what there is', () => {
    expect(checklistSummary([])).toBe('');
    expect(checklistSummary(dayChecklist([{ ...list, items: [list.items[1]] }], [], '2026-12-25'))).toBe('0 of 1 today');
  });

  it('counts "some days" items over the week', () => {
    const gym = { ...list, items: [{ id: 'g', title: 'Gym', cadence: 'days' as const, days: 3 }] };
    expect(weekDates('2026-12-25')).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(cadenceLabel(gym.items[0])).toBe('3 days a week');
    expect(daysPerWeek({ id: 'x', title: 'x', cadence: 'days', days: 9 })).toBe(6);
    const ticks = [
      { coach_id: 'jay', item_id: 'g', period: '2026-12-21' },
      { coach_id: 'jay', item_id: 'g', period: '2026-12-23' },
      { coach_id: 'jay', item_id: 'g', period: '2026-12-14' }, // last week
    ];
    const fri = dayChecklist([gym], ticks, '2026-12-25')[0];
    expect([fri.period, fri.done, fri.weekDone, fri.perWeek]).toEqual(['2026-12-25', false, 2, 3]);
    expect(checklistSummary([fri])).toBe('0 of 1 this week');
    const met = dayChecklist([gym], [...ticks, { coach_id: 'jay', item_id: 'g', period: '2026-12-25' }], '2026-12-25')[0];
    expect([met.done, met.weekDone]).toEqual([true, 3]);
    expect(checklistSummary([met])).toBe('1 of 1 this week');
  });
});
