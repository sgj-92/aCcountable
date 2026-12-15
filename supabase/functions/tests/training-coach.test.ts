import { assertEquals } from 'jsr:@std/assert@1';

import { CreatePlanSchema, expandPlan, mondayOf, startShiftDays, UpdateSessionsSchema } from '../training-coach/plan.ts';

const plan = CreatePlanSchema.parse({
  name: 'Lean and sharper at padel',
  start_date: '2026-12-23', // a Wednesday
  phases: [
    {
      name: 'Base',
      weeks: 2,
      sessions: [
        { weekday: 1, activity: 'strength', title: 'Full body A', duration_min: 45, intensity: 'moderate', exercises: [{ name: 'Goblet squat', detail: '3 × 10' }] },
        { weekday: 4, activity: 'padel', title: 'Padel: net play', duration_min: 90, intensity: 'moderate' },
        { weekday: 4, activity: 'yoga', title: 'Mobility', duration_min: 15, intensity: 'easy' },
      ],
    },
    { name: 'Build', weeks: 1, sessions: [{ weekday: 6, activity: 'run', title: 'Intervals', duration_min: 30, intensity: 'hard' }] },
  ],
});

Deno.test('repeats each phase template for its weeks, from the start date on', () => {
  const { sessions, weeks, endDate } = expandPlan(plan);
  assertEquals(weeks, 3);
  assertEquals(endDate, '2027-01-10');
  // The Monday before the start is left out; the Thursday pair keeps its order.
  assertEquals(
    sessions.map((s) => [s.date, s.title, s.position]),
    [
      ['2026-12-24', 'Padel: net play', 0],
      ['2026-12-24', 'Mobility', 1],
      ['2026-12-28', 'Full body A', 0],
      ['2026-12-31', 'Padel: net play', 0],
      ['2026-12-31', 'Mobility', 1],
      ['2027-01-09', 'Intervals', 0],
    ],
  );
  assertEquals(sessions[2].exercises, [{ name: 'Goblet squat', detail: '3 × 10' }]);
});

Deno.test('weeks run Monday to Sunday', () => {
  assertEquals(mondayOf('2026-12-27'), '2026-12-21');
  assertEquals(mondayOf('2026-12-21'), '2026-12-21');
});

Deno.test('checks the changes Claude asks for', () => {
  const ok = UpdateSessionsSchema.safeParse({
    changes: [
      { op: 'update', id: '11111111-1111-4111-8111-111111111111', status: 'skipped', note: 'Ill' },
      { op: 'add', date: '2026-12-26', activity: 'walk', title: 'Easy walk', duration_min: 40, intensity: 'easy' },
    ],
  });
  assertEquals(ok.success, true);
  assertEquals(UpdateSessionsSchema.safeParse({ changes: [{ op: 'remove', id: 'not-an-id' }] }).success, false);
  assertEquals(UpdateSessionsSchema.safeParse({ changes: [{ op: 'add', date: '26/12', activity: 'walk', title: 'x', duration_min: 40, intensity: 'easy' }] }).success, false);
});

Deno.test('starting a draft laid out for an earlier week moves it on by whole weeks', () => {
  assertEquals(startShiftDays('2026-12-14', '2026-12-16'), 0); // this week
  assertEquals(startShiftDays('2026-12-21', '2026-12-16'), 0); // next week
  assertEquals(startShiftDays('2026-12-09', '2026-12-16'), 7); // last Wednesday → this Wednesday
  assertEquals(startShiftDays('2026-11-30', '2026-12-20'), 14);
});

Deno.test('a session can be added to the draft', () => {
  const r = UpdateSessionsSchema.safeParse({
    changes: [{ op: 'add', plan: 'draft', date: '2026-12-24', activity: 'padel', title: 'Padel', duration_min: 90, intensity: 'moderate' }],
  });
  assertEquals(r.success, true);
});
