import { describe, expect, it } from '@jest/globals';

import {
  byMonth,
  clock,
  e1rm,
  exercisesFromPlan,
  exercisesToRepeat,
  fmtSet,
  guessKind,
  intensityFrom,
  keepDone,
  latestByName,
  logStats,
  nameKey,
  nextSet,
  parsePrescription,
  plannedSets,
  records,
  searchNames,
  setRecords,
  summarise,
  totals,
  type WorkoutExercise,
} from '../workout-logic';

describe('parsePrescription', () => {
  it.each([
    ['3 × 8–10 @ RPE 7', { sets: 3, reps: 8, repsMax: 10, rpe: 7 }],
    ['3x12', { sets: 3, reps: 12 }],
    ['3 sets of 10 each side', { sets: 3, reps: 10 }],
    ['5 × 5 @ 60 kg', { sets: 5, reps: 5, kg: 60 }],
    ['4 x 30 s on / 30 s off', { sets: 4, sec: 30 }],
    ['3 × 1 min', { sets: 3, sec: 60 }],
    ['6 × 400 m', { sets: 6, km: 0.4 }],
    ['10 min easy', { sets: 1, sec: 600 }],
    ['5 km steady', { sets: 1, km: 5 }],
    ['2 × 2.5 km', { sets: 2, km: 2.5 }],
  ])('%s', (text, want) => {
    expect(parsePrescription(text)).toEqual(want);
  });

  it('gives up on things it cannot read', () => {
    expect(parsePrescription('AMRAP, good form')).toBeNull();
    expect(parsePrescription('')).toBeNull();
    expect(parsePrescription(undefined)).toBeNull();
  });

  it('caps silly set counts', () => {
    expect(parsePrescription('40 x 10')?.sets).toBe(10);
  });
});

describe('guessKind', () => {
  it('reads it from the prescription first', () => {
    expect(guessKind('Squat', { sets: 3, sec: 30 })).toBe('time');
    expect(guessKind('Squat', { sets: 1, km: 5 })).toBe('distance');
  });
  it('then the known kind, then the name', () => {
    expect(guessKind('Push-ups', { sets: 3, reps: 10 }, 'weight')).toBe('weight');
    expect(guessKind('Push-ups', { sets: 3, reps: 10 })).toBe('reps');
    expect(guessKind('Side plank', null)).toBe('time');
    expect(guessKind('Walking lunges', null)).toBe('weight');
    expect(guessKind('Goblet squat', { sets: 3, reps: 10 })).toBe('weight');
  });
});

describe('plannedSets', () => {
  const last = [
    { kg: 20, reps: 10, done: true, warmup: true },
    { kg: 40, reps: 8, done: true },
    { kg: 42.5, reps: 6, done: true },
    { kg: 50, reps: 5, done: false },
  ];
  it('takes the prescription and last time’s heaviest working weight', () => {
    expect(plannedSets('weight', { sets: 3, reps: 8 }, last)).toEqual([
      { kg: 42.5, reps: 8, done: false },
      { kg: 42.5, reps: 8, done: false },
      { kg: 42.5, reps: 8, done: false },
    ]);
  });
  it('uses the coach’s weight when given', () => {
    expect(plannedSets('weight', { sets: 1, reps: 5, kg: 60 }, last)).toEqual([{ kg: 60, reps: 5, done: false }]);
  });
  it('copies last time without a prescription, else empty sets', () => {
    expect(plannedSets('weight', null, last)).toEqual([
      { kg: 40, reps: 8, done: false },
      { kg: 42.5, reps: 6, done: false },
    ]);
    expect(plannedSets('weight', null)).toHaveLength(3);
    expect(plannedSets('time', null)).toHaveLength(1);
  });
  it('time sets carry no reps', () => {
    expect(plannedSets('time', { sets: 2, sec: 45 })).toEqual([
      { sec: 45, done: false },
      { sec: 45, done: false },
    ]);
  });
});

describe('exercisesFromPlan', () => {
  it('turns a coach’s list into sets to log', () => {
    const last = new Map([['goblet squat', { date: '2026-12-01', workoutId: 'w0', kind: 'weight' as const, sets: [{ kg: 24, reps: 10, done: true }] }]]);
    const out = exercisesFromPlan(
      [
        { name: ' Goblet squat ', detail: '3 × 8–10 @ RPE 7' },
        { name: 'Plank', detail: '3 × 40 s', notes: 'Brace' },
        { name: '', detail: 'nothing' },
      ],
      last,
      new Map(),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ name: 'Goblet squat', kind: 'weight', target: '3 × 8–10 @ RPE 7' });
    expect(out[0].sets[0]).toEqual({ kg: 24, reps: 8, done: false });
    expect(out[1]).toMatchObject({ name: 'Plank', kind: 'time', notes: 'Brace' });
    expect(out[1].sets).toHaveLength(3);
  });
});

describe('repeat and next set', () => {
  it('repeats only working sets, unticked', () => {
    const out = exercisesToRepeat([
      { name: 'Row', kind: 'weight', target: '', notes: 'x', sets: [{ kg: 10, reps: 10, done: true, warmup: true }, { kg: 30, reps: 8, rpe: 8, done: true }] },
    ]);
    expect(out[0].sets).toEqual([{ kg: 30, reps: 8, done: false }]);
    expect(out[0].notes).toBeNull();
  });
  it('a new set copies the last one', () => {
    expect(nextSet([{ kg: 30, reps: 8, done: true, rpe: 9 }])).toEqual({ kg: 30, reps: 8, done: false });
    expect(nextSet([])).toEqual({ done: false });
  });
});

describe('numbers', () => {
  it('e1rm', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 5)).toBe(116.7);
    expect(e1rm(100, 20)).toBeNull();
    expect(e1rm(null, 5)).toBeNull();
  });
  it('formats sets', () => {
    expect(fmtSet({ kg: 42.5, reps: 8, done: true }, 'weight')).toBe('42.5 kg × 8');
    expect(fmtSet({ reps: 12, done: true }, 'reps')).toBe('12 reps');
    expect(fmtSet({ sec: 90, done: true }, 'time')).toBe('1:30');
    expect(fmtSet({ sec: 120, done: true }, 'time')).toBe('2 min');
    expect(fmtSet({ km: 5, sec: 1500, done: true }, 'distance')).toBe('5 km in 25:00');
    expect(clock(3725)).toBe('1:02:05');
  });
  it('summarises', () => {
    const same = [1, 2, 3].map(() => ({ kg: 40, reps: 8, done: true }));
    expect(summarise(same, 'weight')).toBe('3 × 8 @ 40 kg');
    expect(summarise([{ kg: 40, reps: 8, done: true }, { kg: 42.5, reps: 6, done: true }], 'weight')).toBe('40 × 8, 42.5 × 6');
    expect(summarise([{ sec: 45, done: true }, { sec: 45, done: true }], 'time')).toBe('2 × 45 s');
    expect(summarise([{ kg: 40, reps: 8, done: false }], 'weight')).toBe('No sets done');
  });
  it('totals skip warm-ups and unticked sets', () => {
    expect(
      totals([
        { kind: 'weight', sets: [{ kg: 20, reps: 10, done: true, warmup: true }, { kg: 40, reps: 8, done: true }, { kg: 40, reps: 8, done: false }] },
        { kind: 'time', sets: [{ sec: 30, done: true }] },
      ]),
    ).toEqual({ exercises: 2, setsDone: 2, setsTotal: 3, volumeKg: 320 });
  });
  it('intensity from RPE', () => {
    expect(intensityFrom([{ sets: [{ rpe: 9, done: true }, { rpe: 8.5, done: true }] }], 'easy')).toBe('hard');
    expect(intensityFrom([{ sets: [{ rpe: 6, done: true }] }], 'hard')).toBe('easy');
    expect(intensityFrom([{ sets: [{ done: true }] }], 'moderate')).toBe('moderate');
  });
});

describe('records', () => {
  const history = [{ sets: [{ kg: 40, reps: 8, done: true }, { kg: 45, reps: 3, done: true }, { kg: 60, reps: 1, done: true, warmup: true }] }];
  const before = records(history);
  it('ignores warm-ups', () => {
    expect(before.heaviest).toBe(45);
    expect(before.bestE1rm).toBe(50.7);
  });
  it('spots a heavier set, else a better 1RM', () => {
    expect(setRecords({ kg: 47.5, reps: 2, done: true }, 'weight', before, true)).toEqual(['Heaviest']);
    expect(setRecords({ kg: 40, reps: 12, done: true }, 'weight', before, true)).toEqual(['Best 1RM']);
    expect(setRecords({ kg: 40, reps: 5, done: true }, 'weight', before, true)).toEqual([]);
  });
  it('no records the first time, or for unticked sets', () => {
    expect(setRecords({ kg: 100, reps: 5, done: true }, 'weight', records([]), false)).toEqual([]);
    expect(setRecords({ kg: 100, reps: 5, done: false }, 'weight', before, true)).toEqual([]);
  });
});

describe('finishing', () => {
  it('keeps ticked sets and drops empty exercises', () => {
    const ex = (id: string, done: boolean[]): WorkoutExercise => ({
      id,
      workout_id: 'w',
      position: 0,
      name: id,
      kind: 'weight',
      target: '',
      notes: null,
      sets: done.map((d) => ({ kg: 10, reps: 5, done: d })),
    });
    const r = keepDone([ex('a', [true, false]), ex('b', [false])]);
    expect(r.keep.map((e) => [e.id, e.sets.length])).toEqual([['a', 1]]);
    expect(r.drop).toEqual(['b']);
    expect(r.dropped).toBe(2);
  });
});

describe('history', () => {
  it('weekly stats and streak', () => {
    const done = [
      { date: '2026-12-21', minutes: 50 }, // Mon this week
      { date: '2026-12-15', minutes: 40 },
      { date: '2026-12-08', minutes: 30 },
      { date: '2026-11-20', minutes: 30 },
    ];
    expect(logStats(done, '2026-12-23')).toEqual({ thisWeek: 1, thisMonth: 3, minutesThisWeek: 50, streakWeeks: 3 });
    // Nothing yet this week: the streak still counts up to last week.
    expect(logStats(done.slice(1), '2026-12-23').streakWeeks).toBe(2);
  });
  it('groups by month, newest first', () => {
    expect(byMonth([{ date: '2026-11-02' }, { date: '2026-12-05' }, { date: '2026-12-01' }]).map((g) => [g.month, g.items.length])).toEqual([
      ['2026-12', 2],
      ['2026-11', 1],
    ]);
  });
  it('latest entry per exercise, skipping the current workout and empty ones', () => {
    const rows = [
      { name: 'Squat', date: '2026-12-01', workoutId: 'a', kind: 'weight' as const, sets: [{ kg: 50, reps: 5, done: true }] },
      { name: 'squat ', date: '2026-12-10', workoutId: 'b', kind: 'weight' as const, sets: [{ kg: 55, reps: 5, done: true }] },
      { name: 'Squat', date: '2026-12-20', workoutId: 'now', kind: 'weight' as const, sets: [{ kg: 60, reps: 5, done: true }] },
      { name: 'Row', date: '2026-12-20', workoutId: 'c', kind: 'weight' as const, sets: [{ kg: 60, reps: 5, done: false }] },
    ];
    const m = latestByName(rows, 'now');
    expect(m.get('squat')?.workoutId).toBe('b');
    expect(m.has('row')).toBe(false);
  });
  it('name keys and search', () => {
    expect(nameKey('  Goblet   Squat ')).toBe('goblet squat');
    const items = [{ name: 'Back squat' }, { name: 'Squat jumps' }, { name: 'Goblet squat' }, { name: 'Bench press' }];
    expect(searchNames(items, 'squat').map((i) => i.name)).toEqual(['Squat jumps', 'Back squat', 'Goblet squat']);
    expect(searchNames(items, 'press bench').map((i) => i.name)).toEqual(['Bench press']);
  });
});
