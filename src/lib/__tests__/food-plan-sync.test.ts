import { describe, expect, it, jest } from '@jest/globals';

import {
  cleanFoodPlan,
  foodPlanSlots,
  normalizeReadLine,
  planFoodPlan,
  type FoodPlanLine,
  type PlanMealRow,
} from '../../../supabase/functions/ledger-sync/logic';
import type { TrainingSession } from '../api';
import { autoDayTypes, dayTypesForTraining } from '../auto-day-type';
import type { DayType } from '../day-types';
import { foodPlanGroups } from '../food-plan';
import { buildLedgerSnapshot } from '../ledger';
import type { PlanItem } from '../plans';

jest.mock('../supabase', () => ({ supabase: {} }));

const date = '2026-12-22';
const dt = (id: string, name: string, acts: string[]): DayType => ({
  id,
  name,
  position: 0,
  kcal: 2000,
  protein_g: 180,
  carbs_g: 200,
  fat_g: 60,
  sessions: acts.map((a) => ({ activity: a as DayType['sessions'][number]['activity'], whoop_activity: null, duration_min: 60, intensity: 'moderate' as const })),
  meals: [],
  notes: null,
});
const rest = dt('rest', 'Rest day', []);
const padel = dt('padel', 'Padel day', ['padel']);
const gym = dt('gym', 'Strength day', ['strength']);
const hiit = dt('hiit', 'HIIT day', ['hiit']);
const padelGym = dt('pg', 'Padel and gym', ['padel', 'strength']);
const all = [rest, padel, gym, hiit];
const s = (activity: string, notes: string | null = 'From Ledger'): Pick<TrainingSession, 'date' | 'activity' | 'notes'> => ({ date, activity: activity as TrainingSession['activity'], notes });

describe('day types from training', () => {
  it('matches each session to a day type, by kind of training', () => {
    expect(dayTypesForTraining(['padel'], all).map((d) => d.id)).toEqual(['padel']);
    expect(dayTypesForTraining(['padel', 'strength'], all).map((d) => d.id)).toEqual(['padel', 'gym']);
    expect(dayTypesForTraining(['tennis'], all).map((d) => d.id)).toEqual(['padel']);
    // One day type that covers both beats two.
    expect(dayTypesForTraining(['strength', 'padel'], [...all, padelGym]).map((d) => d.id)).toEqual(['pg']);
    // Nothing matches yoga: left out.
    expect(dayTypesForTraining(['yoga'], all)).toEqual([]);
  });

  const base = { date, today: date, dayTypes: all, hasPlannedFoods: false };
  it('sets the day type from training unless you picked one', () => {
    const r = autoDayTypes({ ...base, sessions: [s('padel')], assigned: { ids: [], source: null } });
    expect(r?.chosen.map((d) => d.id)).toEqual(['padel']);
    expect(autoDayTypes({ ...base, sessions: [s('padel')], assigned: { ids: ['rest'], source: 'manual' } })).toBeNull();
    // Your program's day gives way to the training that's actually planned.
    expect(autoDayTypes({ ...base, sessions: [s('hiit')], assigned: { ids: ['padel'], source: 'program' } })?.chosen.map((d) => d.id)).toEqual(['hiit']);
    // Already right: nothing to do.
    expect(autoDayTypes({ ...base, sessions: [s('padel')], assigned: { ids: ['padel'], source: 'training' } })).toBeNull();
    // Past days stay as they were.
    expect(autoDayTypes({ ...base, today: '2026-12-23', sessions: [s('padel')], assigned: { ids: [], source: null } })).toBeNull();
  });

  it('ignores sessions a day type planned, and goes back to rest when training set it and the training goes', () => {
    expect(autoDayTypes({ ...base, sessions: [s('padel', 'Planned with day type')], assigned: { ids: [], source: null } })).toBeNull();
    expect(autoDayTypes({ ...base, sessions: [], assigned: { ids: ['padel'], source: 'training' } })?.chosen.map((d) => d.id)).toEqual(['rest']);
    expect(autoDayTypes({ ...base, sessions: [], assigned: { ids: ['padel'], source: 'program' } })).toBeNull();
  });

  it('keeps foods you planned yourself on a day with no day type', () => {
    expect(autoDayTypes({ ...base, hasPlannedFoods: true, sessions: [s('padel')], assigned: { ids: [], source: null } })?.keepPlan).toBe(true);
    expect(autoDayTypes({ ...base, hasPlannedFoods: true, sessions: [s('padel')], assigned: { ids: ['rest'], source: 'training' } })?.keepPlan).toBe(false);
  });
});

const line = (id: string, text: string, time: string | null = null, done = false): FoodPlanLine => ({ id, text, time, done });
const slots = foodPlanSlots(['breakfast', 'lunch', 'dinner']);

describe('Ledger’s Food Plan', () => {
  it('cleans the lines; no field means an older Ledger', () => {
    expect(cleanFoodPlan(undefined)).toBeNull();
    expect(cleanFoodPlan([])).toEqual([]);
    expect(
      cleanFoodPlan([
        { id: 'm1', text: '  Breakfast:  eggs <b>', time: '8:00', done: false },
        { id: 'm1', text: 'dup' },
        { id: 'bad\nid', text: 'x' },
        { id: 'x'.repeat(121), text: 'x' },
        { id: 'm2', text: 'Lunch', time: '13:05', done: 1 },
      ]),
    ).toEqual([line('m1', 'Breakfast: eggs b'), line('m2', 'Lunch', '13:05', true)]);
  });

  it('fills slots in time order, one line per meal; ticked lines plan nothing', () => {
    const c = planFoodPlan([line('a', 'Dinner: salmon', '19:00'), line('b', 'Breakfast: eggs', '08:00'), line('c', 'Snack', null, true)], [], slots);
    expect(c.meals.map((m) => [m.meal, m.line.id, m.keepFrom])).toEqual([
      ['breakfast', 'b', null],
      ['lunch', 'a', null],
    ]);
    expect(c.replaceAll).toBe(true);
    expect(c.unchanged).toBe(false);
    expect(slots).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'meal5', 'meal6']);
  });

  it('skips unchanged lines and moves kept ones', () => {
    const existing: PlanMealRow[] = [{ meal: 'breakfast', name: 'Meal 1', minutes: 480, ledger_line_id: 'b', line_text: 'Breakfast: eggs' }];
    // Unchanged lines: nothing happens (foods you added in aCcountable since stay).
    expect(planFoodPlan([line('b', 'Breakfast: eggs', '08:00')], existing, slots).unchanged).toBe(true);
    // An earlier line arrives: breakfast's foods move to the next slot without being read again.
    const c = planFoodPlan([line('z', 'Early shake', '06:00'), line('b', 'Breakfast: eggs', '08:00')], existing, slots);
    expect(c.meals.map((m) => [m.meal, m.line.id, m.keepFrom])).toEqual([
      ['breakfast', 'z', null],
      ['lunch', 'b', 'breakfast'],
    ]);
    // Edited text: read again.
    expect(planFoodPlan([line('b', 'Breakfast: 3 eggs', '08:00')], existing, slots).meals[0].keepFrom).toBeNull();
  });

  it('names meals Meal 1, 2… in Ledger’s order, and renames without reading again', () => {
    const lines = [line('a', '4 Eggs, 50g Smoked Salmon & Iced Latte'), line('b', 'White Fish, Chicken Breast w/ Veggies'), line('c', 'Chicken Thigh & Salad', null, true), line('d', 'Greek Yoghurt w/ Mango')];
    const c = planFoodPlan(lines, [], slots);
    expect(c.meals.map((m) => [m.meal, m.name])).toEqual([
      ['breakfast', 'Meal 1'],
      ['lunch', 'Meal 2'],
      ['dinner', 'Meal 4'],
    ]);
    // Named by the AI before: same text, so the foods are kept and only the name changes.
    const existing: PlanMealRow[] = [{ meal: 'breakfast', name: 'Breakfast', minutes: 480, ledger_line_id: 'a', line_text: lines[0].text }];
    const r = planFoodPlan([lines[0]], existing, slots);
    expect(r.unchanged).toBe(false);
    expect(r.meals[0]).toMatchObject({ meal: 'breakfast', keepFrom: 'breakfast', name: 'Meal 1' });
  });

  it('accepts Ledger’s id shapes', () => {
    expect(cleanFoodPlan([{ id: '2026-12-22_m0', text: 'a' }, { id: 'l3k9x2ab', text: 'b' }])?.map((l) => l.id)).toEqual(['2026-12-22_m0', 'l3k9x2ab']);
  });

  it('a ticked line merged with a meal keeps that meal; one ticked before it was merged plans nothing', () => {
    const existing: PlanMealRow[] = [
      { meal: 'breakfast', name: 'Meal 1', minutes: 480, ledger_line_id: 'b', line_text: 'Breakfast: eggs' },
      { meal: 'lunch', name: 'Meal 2', minutes: 780, ledger_line_id: 'l', line_text: 'Lunch: wrap' },
    ];
    const lines = [line('b', 'Breakfast: eggs', '08:00', true), line('l', 'Lunch: wrap', '13:00'), line('s', 'Snack: bar', '16:00', true)];
    const c = planFoodPlan(lines, existing, slots);
    expect(c.meals.map((m) => [m.meal, m.line.id, m.keepFrom])).toEqual([
      ['breakfast', 'b', 'breakfast'],
      ['lunch', 'l', 'lunch'],
    ]);
    expect(c.unchanged).toBe(true);
  });

  it('a partly eaten meal keeps its slot when an earlier line arrives', () => {
    const existing: PlanMealRow[] = [{ meal: 'breakfast', name: 'Meal 1', minutes: 480, ledger_line_id: 'b', line_text: 'Breakfast: eggs' }];
    const c = planFoodPlan([line('z', 'Early shake', '06:00'), line('b', 'Breakfast: eggs', '08:00')], existing, slots, ['breakfast']);
    expect(c.meals.map((m) => [m.meal, m.line.id, m.keepFrom])).toEqual([
      ['breakfast', 'b', 'breakfast'],
      ['lunch', 'z', null],
    ]);
  });

  it('with nothing left to eat, only Ledger’s deleted meals go', () => {
    const existing: PlanMealRow[] = [{ meal: 'breakfast', name: 'Meal 1', minutes: 480, ledger_line_id: 'b', line_text: 'x' }];
    // The line is deleted in Ledger: its meal goes, the rest of the day stays.
    expect(planFoodPlan([], existing, slots)).toMatchObject({ unchanged: false, replaceAll: false, meals: [] });
    // Ticked after merging: it stays as that meal, and replaces nothing.
    expect(planFoodPlan([line('b', 'x', '08:00', true)], existing, slots)).toMatchObject({ unchanged: true, replaceAll: false });
    expect(planFoodPlan([], [], slots)).toMatchObject({ unchanged: true, replaceAll: false });
  });

  it('makes the AI’s reading safe', () => {
    const lines = [line('b', '08:30 Breakfast: 3 eggs, toast')];
    const r = normalizeReadLine(
      {
        id: 'b',
        name: '',
        time: '07:00',
        foods: [
          { name: 'Egg', grams: 150, unit_name: 'egg', unit_g: 50, kcal_100g: 143, protein_100g: 12.6, carbs_100g: 0.7, fat_100g: 9.5 },
          { name: 'Toast', grams: 40, unit_name: '', unit_g: 0, kcal_100g: 9999, protein_100g: 9, carbs_100g: 49, fat_100g: 3 },
          { name: 'Nothing', grams: 0 },
        ],
      },
      lines,
    );
    expect(r).toMatchObject({ id: 'b', name: 'Breakfast', time: '07:00' });
    expect(r!.foods).toHaveLength(2);
    expect(r!.foods[0]).toMatchObject({ unit_name: 'egg', unit_g: 50 });
    expect(r!.foods[1]).toMatchObject({ unit_name: null, unit_g: null, kcal_100g: 950 });
    expect(normalizeReadLine({ id: 'other' }, lines)).toBeNull();
  });
});

const item = (id: string, meal: PlanItem['meal'], kcal: number): PlanItem => ({
  id, date, meal, position: 0, name: id, kcal_100g: kcal, protein_100g: 0, carbs_100g: 0, fat_100g: 0,
  min_g: 100, typical_g: 100, max_g: 100, unit_name: null, unit_g: null, fixed_g: null, source: 'ai', source_ref: null, logged_entry_id: null,
});

describe('the food plan on Today', () => {
  it('groups planned foods by meal, named and timed as planned, timed meals first', () => {
    const g = foodPlanGroups(
      [
        { item: item('rice', 'lunch', 350), grams: 100 },
        { item: item('eggs', 'breakfast', 143), grams: 100 },
        { item: item('nuts', 'snack', 600), grams: 30 },
      ],
      [{ date, meal: 'lunch', name: 'Post-padel', minutes: 780, ledger_line_id: 'l1' }],
      [
        { key: 'breakfast', label: 'Meal 1' },
        { key: 'lunch', label: 'Meal 2' },
        { key: 'snack', label: 'Snacks' },
      ],
      { breakfast: { minutes: 450 } },
    );
    expect(g.map((x) => [x.name, x.minutes, x.kcal, x.fromLedger])).toEqual([
      ['Meal 1', 450, 143, false],
      ['Post-padel', 780, 350, true],
      ['Snacks', null, 180, false],
    ]);
  });

  it('tells Ledger which of its lines a meal came from', () => {
    const snap = buildLedgerSnapshot({
      date, sessions: [], slots: [{ key: 'lunch', label: 'Meal 2' }], food: [], plan: [item('rice', 'lunch', 350)],
      planMeals: [{ date, meal: 'lunch', name: 'Post-padel', minutes: 780, ledger_line_id: 'l1' }],
      isLogged: () => false, gramsFor: () => 100, times: null, target: null, dayType: null, diaryOnly: false, weightKg: null, restCarbsG: null,
    });
    expect(snap.meals[0]).toMatchObject({ name: 'Post-padel', time: '13:00', planLineId: 'l1' });
  });
});
