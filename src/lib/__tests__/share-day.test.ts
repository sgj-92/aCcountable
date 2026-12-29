import { describe, expect, it } from '@jest/globals';

import type { FoodEntry } from '../api';
import { shareDayText, shareMeals, shortFoodName } from '../share-day';

const slots = [
  { key: 'breakfast', label: 'Meal 1' },
  { key: 'lunch', label: 'Meal 2' },
  { key: 'dinner', label: 'Meal 3' },
] as const;

let n = 0;
const food = (meal: string, name: string, kcal: number, eaten_at: number | null): FoodEntry =>
  ({
    id: `f${n++}`,
    date: '2026-12-09',
    meal,
    name,
    kcal,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    eaten_at,
    created_at: '2026-12-09T12:00:00Z',
  }) as unknown as FoodEntry;

describe('share day', () => {
  it('shortens names to before their details', () => {
    expect(shortFoodName('Espresso (double shot, Native Blend)')).toBe('Espresso');
    expect(shortFoodName('Oat milk latte · Costa')).toBe('Oat milk latte');
    expect(shortFoodName('Chicken thigh, with skin')).toBe('Chicken thigh, with skin');
  });

  it('groups by meal in the meals’ order, with the first time', () => {
    const meals = shareMeals(
      [food('dinner', 'Steak', 500, 19 * 60), food('breakfast', 'Eggs (2)', 150, 8 * 60), food('breakfast', 'Toast', 100, 8 * 60 + 5)],
      [...slots],
      false,
    );
    expect(meals).toEqual([
      { title: 'Meal 1 · 08:00', kcal: 250, foods: ['Eggs', 'Toast'] },
      { title: 'Meal 3 · 19:00', kcal: 500, foods: ['Steak'] },
    ]);
  });

  it('groups by the hour eaten when meals go by time', () => {
    const meals = shareMeals(
      [food('lunch', 'Espresso', 5, 16 * 60 + 10), food('breakfast', 'Cheese', 235, 15 * 60), food('lunch', 'Milk', 195, 16 * 60)],
      [...slots],
      true,
    );
    expect(meals.map((m) => [m.title, m.kcal, m.foods])).toEqual([
      ['15:00', 235, ['Cheese']],
      ['16:00', 200, ['Milk', 'Espresso']],
    ]);
  });
});

describe('share day as text', () => {
  const summary = {
    eaten: { kcal: 2533, protein: 229.4, carbs: 152, fat: 112 },
    target: { kcal: 2034, protein: 148, carbs: 240, fat: 53 },
    training: [{ label: 'Other', minutes: 38, kcal: 116 }],
    meals: [
      { title: '14:00', kcal: 781, foods: ['Beef Mince w/ Cheese', 'Mandarin orange'] },
      { title: '17:29', kcal: 583, foods: ['Protein Shake'] },
    ],
    foodCount: 14,
  };

  it('lays out totals, training and each meal as plain lines', () => {
    expect(shareDayText(summary, { dateLabel: 'Wednesday 9 December', title: 'Rest day' })).toBe(
      [
        'Wednesday 9 December · Rest day',
        '',
        '🔥 2,533 / 2,034 kcal (499 over)',
        'Protein 229 / 148 g',
        'Fat 112 / 53 g',
        'Carbs 152 / 240 g',
        '',
        '🏋️ Training',
        '• Other · 38 min (+116 kcal)',
        '',
        '🍽️ Food · 14 items',
        '• 14:00 · 781 kcal',
        '   Beef Mince w/ Cheese, Mandarin orange',
        '• 17:29 · 583 kcal',
        '   Protein Shake',
        '',
        'Tracked with aCcountable',
      ].join('\n'),
    );
  });

  it('says rest day and nothing logged when empty', () => {
    const text = shareDayText({ ...summary, training: [], meals: [], foodCount: 0, eaten: { kcal: 0, protein: 0, carbs: 0, fat: 0 } }, { dateLabel: 'Today', title: 'Rest day' });
    expect(text).not.toContain('kcal (');
    expect(text).toContain('• Rest day');
    expect(text).toContain('🍽️ Food · 0 items\n• Nothing logged');
  });

  it('shares a written day as written, with water and steps, and no zeros', () => {
    const empty = { ...summary, meals: [], foodCount: 0, eaten: { kcal: 0, protein: 0, carbs: 0, fat: 0 } };
    const text = shareDayText(empty, {
      dateLabel: 'Monday 28 December',
      title: 'Strength day',
      note: 'Diary only: not counted',
      written: '4 Eggs, Smoked Salmon & Iced Latte\n\n- Mandarin & Banana',
      water: { ml: 1500, target: 2500 },
      steps: 10412,
    });
    expect(text).toBe(
      [
        'Monday 28 December · Strength day',
        '',
        '💧 Water 1.5 L / 2.5 L',
        '👟 10,412 steps',
        '',
        '🏋️ Training',
        '• Other · 38 min (+116 kcal)',
        '',
        '📝 What I ate',
        '• 4 Eggs, Smoked Salmon & Iced Latte',
        '• Mandarin & Banana',
        '',
        'Tracked with aCcountable',
      ].join('\n'),
    );
  });
});
