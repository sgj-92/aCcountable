import { describe, expect, it, jest } from '@jest/globals';

import { combineDayTypes, restKcalOf, type DayType } from '../day-types';

jest.mock('../supabase', () => ({ supabase: {} }));

const dt = (id: string, name: string, kcal: number, sessions: DayType['sessions'] = [], meals: DayType['meals'] = []): DayType => ({
  id, name, position: 0, kcal, protein_g: 148, carbs_g: Math.round((kcal - 148 * 4 - 53 * 9) / 4), fat_g: 53, sessions, meals, notes: null,
});
const padel = { activity: 'padel' as const, whoop_activity: 'Padel', duration_min: 90, intensity: 'moderate' as const };
const hiit = { activity: 'hiit' as const, whoop_activity: null, duration_min: 45, intensity: 'hard' as const };
const rest = dt('r', 'Rest day', 1918);
const padelDay = dt('p', 'Padel day', 2601, [padel]);
const hiitDay = dt('h', 'HIIT day', 2300, [hiit]);

describe('combining day types', () => {
  it('builds the day: rest calories plus each one’s extra, all the training, protein and fat from the first', () => {
    const c = combineDayTypes([hiitDay, padelDay], restKcalOf([rest, padelDay, hiitDay]))!;
    expect(c.name).toBe('HIIT + Padel day');
    expect(c.kcal).toBe(1918 + (2300 - 1918) + (2601 - 1918));
    expect(c.sessions).toEqual([hiit, padel]);
    expect([c.protein_g, c.fat_g]).toEqual([148, 53]);
    // Carbs take the difference from the first day type's agreed numbers.
    expect(c.carbs_g).toBe(Math.round(hiitDay.carbs_g + (c.kcal - hiitDay.kcal) / 4));
    expect(c.id).toBe('h');
  });

  it('leaves a single day type as it is, and a rest day picked with training adds nothing', () => {
    expect(combineDayTypes([padelDay], 1918)).toBe(padelDay);
    expect(combineDayTypes([rest, padelDay], 1918)).toBe(padelDay);
    expect(combineDayTypes([], 1918)).toBeUndefined();
  });

  it('uses the rest day type, else the lowest day type, as the base', () => {
    expect(restKcalOf([padelDay, rest])).toBe(1918);
    expect(restKcalOf([padelDay, hiitDay])).toBe(2300);
    expect(restKcalOf([])).toBe(0);
  });
});

describe('planning the day’s sessions', () => {
  it('adds only the planned sessions the day doesn’t already have', () => {
    const { missingSessions } = jest.requireActual<typeof import('../day-types')>('../day-types');
    expect(missingSessions([{ activity: 'hiit' }, { activity: 'padel' }], ['padel']).map((s) => s.activity)).toEqual(['hiit']);
    expect(missingSessions([{ activity: 'padel' }, { activity: 'padel' }], ['padel']).map((s) => s.activity)).toEqual(['padel']);
    expect(missingSessions([{ activity: 'hiit' }], [])).toHaveLength(1);
  });
});
