import { describe, expect, it, jest } from '@jest/globals';

import { amountChoices, amountOf, labelMismatch, servingUnit } from '../label';

jest.mock('../supabase', () => ({ supabase: {} }));
jest.mock('../scan', () => ({ prepareImageAt: jest.fn() }));

describe('nutrition labels', () => {
  it('scales per-100 values to an amount', () => {
    expect(amountOf({ kcal: 452, protein: 9.1, carbs: 62.5, fat: 17.8 }, 40)).toEqual({ kcal: 181, protein_g: 3.6, carbs_g: 25, fat_g: 7.1 });
  });

  it('spots calories that don’t match the macros', () => {
    expect(labelMismatch({ kcal: 452, protein: 9.1, carbs: 62.5, fat: 17.8 })).toBe(false);
    expect(labelMismatch({ kcal: 152, protein: 9.1, carbs: 62.5, fat: 17.8 })).toBe(true);
    expect(labelMismatch({ kcal: 2, protein: 0, carbs: 0.3, fat: 0 })).toBe(false);
  });

  it('offers a serving, 100 g and the pack', () => {
    expect(amountChoices({ serving_label: '1 bar', serving_size: 40, pack_size: 160, per: 'g' })).toEqual([
      { label: '1 bar · 40 g', grams: 40 },
      { label: '100 g', grams: 100 },
      { label: 'Whole pack · 160 g', grams: 160 },
    ]);
    expect(amountChoices({ serving_label: '30 g', serving_size: 30, pack_size: 0, per: 'g' })[0].label).toBe('1 serving · 30 g');
    expect(amountChoices({ serving_label: '', serving_size: 0, pack_size: 100, per: 'ml' })).toEqual([{ label: '100 ml', grams: 100 }]);
  });

  it('turns a countable serving into a unit', () => {
    expect(servingUnit('1 bar (40 g)', 40)).toEqual({ name: 'bar', grams: 40 });
    expect(servingUnit('One biscuit', 12)).toEqual({ name: 'biscuit', grams: 12 });
    expect(servingUnit('30 g', 30)).toBeNull();
    expect(servingUnit('1 serving', 30)).toBeNull();
    expect(servingUnit('1 bar', 0)).toBeNull();
  });
});
