import { describe, expect, it, jest } from '@jest/globals';

import { pantryFromEntry, pantrySavedMessage, pantryToFood, pantryToPlanRow, portionLabel, type PantryItem } from '../pantry';

jest.mock('../supabase', () => ({ supabase: {} }));

const eggs: PantryItem = {
  id: 'p1',
  name: 'Eggs',
  kcal_100g: 143,
  protein_100g: 12.6,
  carbs_100g: 0.7,
  fat_100g: 9.5,
  portion_g: 100,
  unit_name: 'egg',
  unit_g: 50,
  meals: ['breakfast'],
  source: 'ai',
  source_ref: null,
};
const rice: PantryItem = { ...eggs, id: 'p2', name: 'Basmati rice (dry)', kcal_100g: 350, portion_g: 75, unit_name: null, unit_g: null, meals: [] };

describe('pantry', () => {
  it('labels portions in pieces when the food is countable', () => {
    expect(portionLabel(eggs, 100)).toBe('2 eggs · 100 g');
    expect(portionLabel(rice, 75)).toBe('75 g');
  });

  it('plans countable foods in whole units around the usual portion', () => {
    const row = pantryToPlanRow(eggs, '2026-11-23', 'breakfast', 0);
    expect([row.min_g, row.typical_g, row.max_g]).toEqual([50, 100, 150]);
  });

  it('plans other foods between half and one and a half portions', () => {
    const row = pantryToPlanRow(rice, '2026-11-23', 'lunch', 3);
    expect([row.min_g, row.typical_g, row.max_g]).toEqual([37.5, 75, 112.5]);
    expect(row.position).toBe(3);
  });

  it('offers the usual portion first when logging', () => {
    const f = pantryToFood(eggs);
    expect(f.servings[0]).toEqual({ label: 'Usual · 2 eggs · 100 g', grams: 100 });
    expect(f.pantryId).toBe('p1');
  });
});

describe('pantryFromEntry', () => {
  const base = { name: 'Porridge', meal: 'breakfast' as const, source: 'manual' as const, source_ref: null };

  it('turns a weighed diary food into per-100 g values with that portion', () => {
    const p = pantryFromEntry({ ...base, kcal: 300, protein_g: 10, carbs_g: 50, fat_g: 6, grams: 250 })!;
    expect(p).toMatchObject({ kcal_100g: 120, protein_100g: 4, carbs_100g: 20, fat_100g: 2.4, portion_g: 250, unit_name: null, meals: ['breakfast'] });
  });

  it('keeps a food logged without a weight as one serving', () => {
    const p = pantryFromEntry({ ...base, kcal: 1140, protein_g: 60, carbs_g: 100, fat_g: 50, grams: null })!;
    expect(p.unit_name).toBe('serving');
    expect(p.portion_g).toBe(210);
    expect(Math.round((p.kcal_100g * p.portion_g) / 100)).toBeCloseTo(1140, -1);
    expect(p.carbs_100g).toBeLessThanOrEqual(100);
  });

  it('keeps database sources, counts photo estimates as AI, and skips foods with no calories', () => {
    expect(pantryFromEntry({ ...base, kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, grams: 50, source: 'usda', source_ref: '123' })).toMatchObject({ source: 'usda', source_ref: '123' });
    expect(pantryFromEntry({ ...base, kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, grams: 50, source: 'photo', source_ref: null })?.source).toBe('ai');
    expect(pantryFromEntry({ ...base, kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, grams: null })).toBeNull();
  });

  it('says what was saved', () => {
    expect(pantrySavedMessage({ added: 1, updated: 0, skipped: 0 }, 'Porridge')).toBe('Added Porridge to your pantry.');
    expect(pantrySavedMessage({ added: 2, updated: 1, skipped: 1 })).toBe('Added 2 foods to your pantry, updated 1 food already in your pantry (1 without calories left out).');
    expect(pantrySavedMessage({ added: 0, updated: 0, skipped: 2 })).toMatch(/^Nothing to save/);
  });
});
