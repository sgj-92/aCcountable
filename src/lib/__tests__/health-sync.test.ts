import { describe, expect, it, jest } from '@jest/globals';

import {
  duplicateSessions,
  humanize,
  matchOtherWorkouts,
  pairDayWorkouts,
  sessionsToAdd,
  toWorkoutRows,
  unusedWorkouts,
  weighInsToAdd,
  weightsToWrite,
} from '../health-sync-logic';
import type { TrainingSession } from '../api';
import type { WhoopWorkout } from '../whoop';

jest.mock('../supabase', () => ({ supabase: {} }));

const at = (s: string) => new Date(s);

describe('linking with Health', () => {
  it('turns workouts into history rows with total calories', () => {
    const rows = toWorkoutRows(
      [
        { id: 'a', start: at('2026-11-30T18:00:00'), end: at('2026-11-30T19:30:00'), name: 'Paddle Sports', kcal: 700, kcalIsTotal: false },
        { id: 'b', start: at('2026-11-30T07:00:00'), end: at('2026-11-30T07:45:00'), name: 'High Intensity Interval Training', kcal: 520, kcalIsTotal: true },
        { id: 'c', start: at('2026-11-30T08:00:00'), end: at('2026-11-30T08:03:00'), name: 'Walking', kcal: 10, kcalIsTotal: true },
        { id: 'd', start: at('2026-11-30T09:00:00'), end: at('2026-11-30T10:00:00'), name: 'Yoga', kcal: null, kcalIsTotal: true },
      ],
      1920,
    );
    expect(rows.map((r) => [r.healthId, r.activity, r.durationMin, r.kcal, r.startedAt])).toEqual([
      ['a', 'padel', 90, 700 + 120, '2026-11-30 18:00:00'],
      ['b', 'hiit', 45, 520, '2026-11-30 07:00:00'],
    ]);
  });

  it('adds the latest weight for days without a weigh-in', () => {
    expect(
      weighInsToAdd(
        [
          { at: at('2026-11-29T07:00:00'), kg: 98.7 },
          { at: at('2026-11-29T21:00:00'), kg: 99.4 },
          { at: at('2026-11-30T07:00:00'), kg: 98.5 },
          { at: at('2026-11-28T07:00:00'), kg: 12 },
        ],
        new Set(['2026-11-30']),
      ),
    ).toEqual([{ date: '2026-11-29', kg: 99.4 }]);
  });

  it('creates sessions only for recent workouts the day has no session of that activity for', () => {
    const rows = toWorkoutRows(
      [
        { id: 'a', start: at('2026-11-30T18:00:00'), end: at('2026-11-30T19:30:00'), name: 'Paddle Sports', kcal: 800, kcalIsTotal: true },
        { id: 'b', start: at('2026-11-30T07:00:00'), end: at('2026-11-30T07:45:00'), name: 'HIIT', kcal: 500, kcalIsTotal: true },
        { id: 'c', start: at('2026-11-20T07:00:00'), end: at('2026-11-20T08:00:00'), name: 'Running', kcal: 600, kcalIsTotal: true },
      ],
      1920,
    );
    const add = sessionsToAdd(rows, [{ date: '2026-11-30', activity: 'padel' }], '2026-11-30');
    expect(add.map((r) => r.activityName)).toEqual(['HIIT']);
  });

  it('names activity types readably', () => {
    expect(humanize('highIntensityIntervalTraining')).toBe('High Intensity Interval Training');
    expect(humanize('HIGH_INTENSITY_INTERVAL_TRAINING')).toBe('High Intensity Interval Training');
    expect(humanize('paddleSports')).toBe('Paddle Sports');
  });
});

describe('unusedWorkouts', () => {
  it('leaves out a workout already behind a confirmed session, once', () => {
    const rows = [
      { date: '2026-12-08', kcal: 640, id: 'a' },
      { date: '2026-12-08', kcal: 640, id: 'b' },
      { date: '2026-12-08', kcal: 910, id: 'c' },
    ];
    const left = unusedWorkouts(rows, [{ date: '2026-12-08', actual_kcal: 640 }]);
    expect(left.map((r) => r.id)).toEqual(['b', 'c']);
  });
});

describe('pairDayWorkouts', () => {
  const w = (h: number, m: number, kcal: number | null, minutes = 45) => ({
    id: `w${h}`,
    start: new Date(2026, 11, 9, h, m),
    end: new Date(2026, 11, 9, h, m + minutes),
    name: 'Running',
    kcal,
    kcalIsTotal: true,
  });

  it('lists the day by start, marks ones already logged (same calories or start), and keeps ones with no calories', () => {
    const out = pairDayWorkouts(
      [w(18, 2, 512), w(7, 0, 300), w(12, 0, null), { ...w(23, 0, 100), start: new Date(2026, 11, 10, 1, 0), end: new Date(2026, 11, 10, 1, 30) }],
      1800,
      '2026-12-09',
      [
        { id: 'a', date: '2026-12-09', actual_kcal: 512, start_time: null },
        { id: 'b', date: '2026-12-09', actual_kcal: null, start_time: '07:00:00' },
      ],
    );
    expect(out.map((r) => [r.startedAt.slice(11, 16), r.kcal, r.loggedAs, r.activity])).toEqual([
      ['07:00', 300, 'b', 'run'],
      ['12:00', null, null, 'run'],
      ['18:02', 512, 'a', 'run'],
    ]);
  });
});

describe('padel logged as "Other"', () => {
  const D = '2026-12-10';
  const w = (startedAt: string, activity: WhoopWorkout['activity'], durationMin: number, kcal: number): WhoopWorkout => ({
    startedAt: `${D} ${startedAt}:00`, date: D, activityName: activity === 'other' ? 'Other' : 'Traditional Strength Training',
    activity, durationMin, kcal, strain: null, avgHr: null,
  });
  const s = (id: string, activity: WhoopWorkout['activity'], extra: Record<string, unknown> = {}) =>
    ({ id, date: D, activity, duration_min: 90, actual_kcal: null, actual_duration_min: null, start_time: null, notes: null, ...extra }) as unknown as TrainingSession;

  it('counts Other as what you use it for, once learned', () => {
    const workout = { id: 'x', start: at(`${D}T20:48:00`), end: at(`${D}T22:35:00`), name: 'Other', kcal: 1337, kcalIsTotal: true };
    expect(toWorkoutRows([workout], 1900)[0].activity).toBe('other');
    expect(toWorkoutRows([workout], 1900, 'padel')[0].activity).toBe('padel');
    expect(pairDayWorkouts([workout], 1900, D, [], 'padel')[0].activity).toBe('padel');
  });

  it('gives a planned session with no workout of its type the day’s Other workout', () => {
    const found = matchOtherWorkouts([w('08:38', 'strength', 61, 532), w('20:48', 'other', 107, 1337)], [s('padel', 'padel'), s('rest', 'other')]);
    expect(found.map((m) => [m.session.id, m.workout.kcal])).toEqual([['padel', 1337]]);
  });

  it('folds an added Other session into the planned padel still waiting for it', () => {
    const out = duplicateSessions(
      [
        s('padel', 'padel'),
        s('other', 'other', { actual_kcal: 1337, actual_duration_min: 107, start_time: '20:48', notes: 'From Apple Health' }),
        s('mine', 'other', { actual_kcal: 300, notes: 'Dog walk' }),
      ],
      'From Apple Health',
    );
    expect(out.map((d) => [d.keep.id, d.drop.id, d.confirm])).toEqual([['padel', 'other', true]]);
  });

  it('drops the second session made from the same workout, keeping the one that isn’t Other', () => {
    const out = duplicateSessions(
      [
        s('other', 'other', { actual_kcal: 1337, start_time: '20:48', notes: 'From Apple Health' }),
        s('padel', 'padel', { actual_kcal: 1337, start_time: '20:48:00' }),
      ],
      'From Apple Health',
    );
    expect(out.map((d) => [d.keep.id, d.drop.id, d.confirm])).toEqual([['padel', 'other', false]]);
  });
});

describe('weightsToWrite', () => {
  const at = (date: string, h = 7) => new Date(`${date}T0${h}:00:00`);

  it('writes new weigh-ins, skipping ones Health already has', () => {
    const r = weightsToWrite(
      [
        { date: '2026-12-10', kg: 98.4 },
        { date: '2026-12-11', kg: 98.1 },
        { date: '2026-11-01', kg: 101 },
      ],
      {},
      [{ at: at('2026-12-10'), kg: 98.4 }],
      '2026-11-18',
    );
    expect(r.write).toEqual([{ date: '2026-12-11', kg: 98.1 }]);
    expect(r.remove).toEqual([]);
    expect(r.known).toEqual({ '2026-12-10': { kg: 98.4 } });
  });

  it('leaves written weigh-ins alone and replaces a changed one', () => {
    const r = weightsToWrite(
      [
        { date: '2026-12-10', kg: 98.4 },
        { date: '2026-12-11', kg: 97.9 },
      ],
      { '2026-12-10': { kg: 98.4, id: 'a' }, '2026-12-11': { kg: 98.1, id: 'b' } },
      [
        { at: at('2026-12-10'), kg: 98.4, ours: true },
        { at: at('2026-12-11'), kg: 98.1, ours: true },
      ],
      '2026-11-18',
    );
    expect(r.remove).toEqual([{ date: '2026-12-11', id: 'b' }]);
    expect(r.write).toEqual([{ date: '2026-12-11', kg: 97.9 }]);
    expect(r.known).toEqual({ '2026-12-10': { kg: 98.4, id: 'a' } });
  });

  it('takes a deleted weigh-in back out, but never one that came from Health', () => {
    const r = weightsToWrite([], { '2026-12-10': { kg: 98.4, id: 'a' }, '2026-12-09': { kg: 98.6 } }, [], '2026-11-18');
    expect(r.remove).toEqual([{ date: '2026-12-10', id: 'a' }]);
    expect(r.known).toEqual({});
  });

  it('does not read back what aCcountable wrote', () => {
    expect(weighInsToAdd([{ at: at('2026-12-12'), kg: 98, ours: true }], new Set())).toEqual([]);
  });
});
