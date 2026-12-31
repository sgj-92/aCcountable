import { describe, expect, it } from '@jest/globals';

import { activeOn, datesLabel, cadenceLabel, listKey, checklistByDay, checklistDayText, checklistRef, checklistSummary, dayChecklist, daysPerWeek, periodFor, weekDates, type CoachChecklist } from '../checklist-logic';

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

describe('checklist on the Journey', () => {
  const lists: CoachChecklist[] = [
    {
      owner_id: 'me',
      coach_id: 'jay',
      expectations: null,
      coach_name: 'Jay',
      updated_at: '2026-12-25T08:00:00Z',
      items: [
        { id: 'a', title: 'Water', cadence: 'daily' },
        { id: 'b', title: 'Steps', cadence: 'daily' },
        { id: 's', title: 'Stretch', cadence: 'days', days: 3 },
        { id: 'w', title: 'Weigh in', cadence: 'weekly' },
      ],
    },
  ];
  const tick = (item_id: string, period: string) => ({ coach_id: 'jay', item_id, period });

  it('counts each day from the first tick to today, leaving weekly items out', () => {
    const days = checklistByDay(lists, [tick('a', '2026-12-28'), tick('s', '2026-12-29'), tick('b', '2026-12-29'), tick('a', '2026-12-29'), tick('w', '2026-12-21')], '2026-12-30');
    expect(Object.keys(days)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(days['2026-12-28']).toEqual({ done: 1, total: 2, extra: 0 });
    expect(days['2026-12-29']).toEqual({ done: 2, total: 2, extra: 1 });
    expect(days['2026-12-30']).toEqual({ done: 0, total: 2, extra: 0 });
  });

  it('shows only today when nothing has been ticked, and nothing without a checklist', () => {
    expect(Object.keys(checklistByDay(lists, [], '2026-12-30'))).toEqual(['2026-12-30']);
    expect(checklistByDay([{ ...lists[0], items: [] }], [], '2026-12-30')).toEqual({});
  });

  it('describes a day', () => {
    expect(checklistDayText({ done: 2, total: 3, extra: 0 })).toBe('2 of 3 done');
    expect(checklistDayText({ done: 2, total: 3, extra: 1 })).toBe('2 of 3 done + 1 more');
    expect(checklistDayText({ done: 0, total: 0, extra: 1 })).toBe('1 ticked');
  });
});

describe('lists a person adds themselves', () => {
  it('keeps a coach’s list and the in-person one apart', () => {
    const base = { owner_id: 'me', coach_id: 'jay', expectations: null, coach_name: 'Jay', updated_at: '' };
    const lists: CoachChecklist[] = [
      { ...base, items: [{ id: 'a', title: 'Water', cadence: 'daily' }] },
      { ...base, added_by: 'client', items: [{ id: 'b', title: 'Squats', cadence: 'daily' }] },
      { ...base, coach_id: 'me', coach_name: 'Dan at the gym', added_by: 'client', items: [{ id: 'c', title: 'Stretch', cadence: 'weekly' }] },
    ];
    const items = dayChecklist(lists, [{ coach_id: 'jay', item_id: 'b', period: '2026-12-30' }], '2026-12-30');
    expect(items.map((d) => [d.item.id, d.list, d.done])).toEqual([
      ['a', 'jay:coach', false],
      ['b', 'jay:client', true],
      ['c', 'me:client', false],
    ]);
    expect(listKey(lists[0])).toBe('jay:coach');
    expect(checklistByDay(lists, [{ coach_id: 'jay', item_id: 'b', period: '2026-12-30' }], '2026-12-30')['2026-12-30']).toEqual({ done: 1, total: 2, extra: 0 });
  });
});

describe('checklist dates', () => {
  const dated = (starts_on: string | null, ends_on: string | null): CoachChecklist => ({ ...list, starts_on, ends_on });

  it('applies between its From and To days, inclusive', () => {
    expect(activeOn(dated(null, null), '2026-01-01')).toBe(true);
    expect(activeOn(dated('2027-01-04', null), '2027-01-03')).toBe(false);
    expect(activeOn(dated('2027-01-04', null), '2027-01-04')).toBe(true);
    expect(activeOn(dated('2027-01-04', '2027-01-31'), '2027-01-31')).toBe(true);
    expect(activeOn(dated('2027-01-04', '2027-01-31'), '2027-02-01')).toBe(false);
  });

  it('describes them', () => {
    const fmt = (d: string) => d.slice(5);
    expect(datesLabel(dated(null, null), fmt)).toBeNull();
    expect(datesLabel(dated('2027-01-04', null), fmt)).toBe('From 01-04 · no end date');
    expect(datesLabel(dated('2027-01-04', '2027-01-31'), fmt)).toBe('01-04 to 01-31');
    expect(datesLabel(dated(null, '2027-01-31'), fmt)).toBe('Until 01-31');
  });

  it('leaves a list out of days it does not cover', () => {
    expect(dayChecklist([dated('2027-01-04', '2027-01-10')], [], '2027-01-11')).toEqual([]);
    expect(dayChecklist([dated('2027-01-04', '2027-01-10')], [], '2027-01-10').length).toBeGreaterThan(0);
    const daily = list.items.filter((i) => i.cadence === 'daily');
    const ticks = daily.map((i) => ({ coach_id: list.coach_id, item_id: i.id, period: '2027-01-08' }));
    const days = checklistByDay([dated('2027-01-08', '2027-01-09')], ticks, '2027-01-11');
    expect(Object.keys(days)).toEqual(['2027-01-08', '2027-01-09']);
    expect(days['2027-01-08']).toMatchObject({ done: daily.length, total: daily.length });
  });
});

