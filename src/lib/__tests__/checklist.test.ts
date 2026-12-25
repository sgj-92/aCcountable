import { describe, expect, it } from '@jest/globals';

import { checklistRef, checklistSummary, dayChecklist, periodFor, type CoachChecklist } from '../checklist-logic';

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
});
