import { describe, expect, it } from '@jest/globals';

import { logSets, SuggestWorkoutSchema } from '../../../supabase/functions/training-coach/plan';

describe('training log for the coach', () => {
  it('writes the working sets short', () => {
    expect(logSets('weight', [{ kg: 20, reps: 10, done: true }, { kg: 20, reps: 10, done: true }])).toBe('2 × 20kg×10');
    expect(logSets('weight', [{ kg: 10, reps: 12, warmup: true, done: true }, { kg: 24, reps: 8, done: true }, { kg: 26, reps: 6, rpe: 9, done: true }])).toBe(
      '24kg×8, 26kg×6 @RPE9',
    );
    expect(logSets('time', [{ sec: 45, done: true }, { sec: 45, done: true }, { sec: 45, done: true }])).toBe('3 × 45s');
    expect(logSets('reps', [{ reps: 12, done: true }, { reps: 10, done: false }])).toBe('12 reps');
    expect(logSets('distance', [{ km: 5, sec: 1500, done: true }])).toBe('5km in 25min');
    expect(logSets('weight', [{ kg: 20, reps: 10, done: false }])).toBe('no sets done');
  });

  it('accepts a suggested workout and fills defaults', () => {
    const w = SuggestWorkoutSchema.parse({
      date: '2026-12-21',
      activity: 'strength',
      title: 'Hotel gym',
      duration_min: 45,
      intensity: 'moderate',
      exercises: [{ name: 'Goblet squat', detail: '3 × 10' }],
    });
    expect(w.focus).toBe('');
    expect(SuggestWorkoutSchema.safeParse({ ...w, exercises: [] }).success).toBe(false);
  });
});
