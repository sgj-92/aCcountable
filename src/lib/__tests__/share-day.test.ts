import { describe, expect, it } from '@jest/globals';

import type { FoodEntry } from '../api';
import { shareMeals, shortFoodName } from '../share-day';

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
