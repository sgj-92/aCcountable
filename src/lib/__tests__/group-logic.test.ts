import { expect, jest, test } from '@jest/globals';

import { groupFeed, groupSummary, initials, mealLines, memberStatus, pickColor, signedKg, stepsWeek, weightSummary } from '../group-logic';
import type { Board, BoardMember } from '../groups';
import { resolveSlots } from '../meals';

jest.mock('../supabase', () => ({ supabase: {} }));

const food = (name: string, meal: string, kcal: number, group_name: string | null = null) => ({
  name,
  meal: meal as BoardMember['food'][number]['meal'],
  kcal,
  protein_g: 10,
  carbs_g: 10,
  fat_g: 5,
  serving: null,
  grams: null,
  eaten_at: null,
  group_id: group_name ? 'g1' : null,
  group_name,
  position: null,
  created_at: '2026-12-15T08:00:00Z',
});

const member = (over: Partial<BoardMember> = {}): BoardMember => ({
  id: 'a',
  name: 'Sam Jones',
  you: false,
  role: 'member',
  visibleFrom: null,
  hidden: false,
  mealSlots: null,
  target: { kcal: 2000, protein_g: 150 },
  food: [],
  loggedDays: [],
  note: null,
  closed: false,
  closedDays: [],
  diaryOnly: false,
  sessions: [],
  planned: [],
  steps: [],
  weighIns: [],
  cheers: { count: 0, mine: false },
  ...over,
});

test('initials and a steady colour', () => {
  expect(initials('Sam Jones')).toBe('SJ');
  expect(initials(' sam ')).toBe('S');
  expect(initials(null)).toBe('?');
  expect(pickColor('abc', ['x', 'y', 'z'])).toBe(pickColor('abc', ['x', 'y', 'z']));
});

test('status follows the day', () => {
  expect(memberStatus(member())).toBe('empty');
  expect(memberStatus(member({ food: [food('Toast', 'breakfast', 200)] }))).toBe('logging');
  expect(memberStatus(member({ note: 'eggs' }))).toBe('logging');
  expect(memberStatus(member({ closed: true }))).toBe('closed');
  expect(memberStatus(member({ hidden: true, closed: true }))).toBe('hidden');
});

test('meals in slot order, a group of foods shown once by its name', () => {
  const m = member({
    food: [
      food('Chicken wrap', 'lunch', 520),
      food('Oats', 'breakfast', 300, 'Porridge'),
      food('Milk', 'breakfast', 100, 'Porridge'),
      food('Banana', 'breakfast', 90),
    ],
  });
  const lines = mealLines(m, resolveSlots(null));
  expect(lines.map((l) => l.key)).toEqual(['breakfast', 'lunch']);
  expect(lines[0]).toMatchObject({ kcal: 490, names: ['Porridge', 'Banana'] });
});

test('steps for the seven days to the date', () => {
  const week = stepsWeek(member({ steps: [{ date: '2026-12-15', steps: 8000 }, { date: '2026-12-10', steps: 12000 }] }), '2026-12-15');
  expect(week).toHaveLength(7);
  expect(week[0]).toEqual({ date: '2026-12-09', steps: 0 });
  expect(week[1].steps).toBe(12000);
  expect(week[6].steps).toBe(8000);
});

test('weight: latest and change since the first shown', () => {
  expect(weightSummary(member())).toBeNull();
  const w = weightSummary(member({ weighIns: [{ date: '2026-12-01', weight_kg: 90.2 }, { date: '2026-12-15', weight_kg: 88.9 }] }));
  expect(w?.latest).toEqual({ date: '2026-12-15', kg: 88.9 });
  expect(w?.change).toEqual({ kg: -1.3, since: '2026-12-01' });
  expect(signedKg(-1.3)).toBe('−1.3 kg');
  expect(signedKg(0.04)).toBe('±0 kg');
  expect(signedKg(0.4)).toBe('+0.4 kg');
});

test('group summary and the week’s feed, newest first', () => {
  const session = { activity: 'padel' as const, whoop_activity: null, duration_min: 90, actual_duration_min: null, actual_kcal: null, start_time: '18:00' };
  const board: Board = {
    group: { id: 'g', name: 'Crew', code: 'K7QM3XPA' },
    date: '2026-12-15',
    members: [
      member({ id: 'me', you: true, food: [food('Toast', 'breakfast', 200)], steps: [{ date: '2026-12-15', steps: 5000 }] }),
      member({
        id: 'sam',
        sessions: [{ ...session, date: '2026-12-15' }, { ...session, date: '2026-12-12' }],
        weighIns: [{ date: '2026-12-01', weight_kg: 90 }, { date: '2026-12-14', weight_kg: 89.4 }],
        closedDays: ['2026-12-13'],
        steps: [{ date: '2026-12-15', steps: 9000 }],
      }),
      member({ id: 'new', hidden: true }),
    ],
  };
  expect(groupSummary(board)).toEqual({ members: 3, sharing: 2, logged: 1, trained: 1, steps: 14000, withSteps: 2 });
  const feed = groupFeed(board);
  expect(feed.map((e) => `${e.kind}:${e.date}`)).toEqual([
    'training:2026-12-15',
    'weigh-in:2026-12-14',
    'closed:2026-12-13',
    'training:2026-12-12',
  ]);
  expect(feed[1]).toMatchObject({ kg: 89.4, change: -0.6 });
});
