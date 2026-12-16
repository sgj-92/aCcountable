import { describe, expect, it, jest } from '@jest/globals';

import {
  categoryOf,
  cleanCategory,
  groupPantry,
  guessCategory,
  matchesSearch,
  pantryCategories,
  pantryFromEntry,
  pantryClusters,
  pantryFromGroup,
  pantrySavedMessage,
  pantryToFood,
  pantryToPlanRow,
  portionLabel,
  type PantryItem,
} from '../pantry';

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

describe('pantry categories', () => {
  it('guesses drinks, snacks and foods from the name', () => {
    expect(guessCategory('Semi-skimmed milk')).toBe('Drinks');
    expect(guessCategory('Oat latte w/ extra shot')).toBe('Drinks');
    expect(guessCategory('Coca-Cola Zero')).toBe('Drinks');
    expect(guessCategory('Chocolate milk')).toBe('Drinks');
    expect(guessCategory('Milk chocolate')).toBe('Snacks');
    expect(guessCategory('Grenade protein bar · Grenade')).toBe('Snacks');
    expect(guessCategory('Salted almonds')).toBe('Snacks');
    expect(guessCategory('Porridge with milk')).toBe('Foods');
    expect(guessCategory('Chicken breast')).toBe('Foods');
    expect(guessCategory('Kale')).toBe('Foods');
    expect(guessCategory('Steak')).toBe('Foods');
    expect(guessCategory('Ginger')).toBe('Foods');
  });

  it('keeps the saved order and adds categories foods use', () => {
    expect(pantryCategories(null)).toEqual(['Foods', 'Drinks', 'Snacks']);
    expect(pantryCategories(['Foods', 'Drinks', 'Snacks', 'Supplements'], [{ category: 'sauces' }, { category: 'drinks' }, { category: null }])).toEqual([
      'Foods',
      'Drinks',
      'Snacks',
      'Supplements',
      'Sauces',
    ]);
    expect(cleanCategory('  post   workout ')).toBe('Post workout');
    expect(cleanCategory('   ')).toBeNull();
  });

  it('files each food once, under its own category or the guess', () => {
    const cats = ['Foods', 'Drinks', 'Snacks', 'Supplements'];
    const items = [
      { name: 'Creatine', category: 'supplements' },
      { name: 'Black coffee', category: null },
      { name: 'Rice', category: null },
      { name: 'Old thing', category: 'Gone' },
    ];
    expect(groupPantry(items, cats).map((g) => [g.name, g.rows.map((r) => r.name)])).toEqual([
      ['Foods', ['Rice', 'Old thing']],
      ['Drinks', ['Black coffee']],
      ['Snacks', []],
      ['Supplements', ['Creatine']],
    ]);
    // A guess whose category was removed falls back to the first one.
    expect(categoryOf({ name: 'Black coffee', category: null }, ['Foods', 'Snacks'])).toBe('Foods');
  });

  it('searches by every word in any order', () => {
    expect(matchesSearch('Greek yoghurt 0% · Fage', 'yog fage')).toBe(true);
    expect(matchesSearch('Greek yoghurt', 'greek milk')).toBe(false);
    expect(matchesSearch('Anything', '  ')).toBe(true);
  });
});

describe('pantryFromGroup', () => {
  const food = (name: string, kcal: number, p: number, grams: number | null) => ({
    name,
    meal: 'snack' as const,
    kcal,
    protein_g: p,
    carbs_g: 10,
    fat_g: 5,
    grams,
    source: 'photo' as const,
    source_ref: null,
  });

  it('adds a weighed group up into one serving of its total weight', () => {
    const g = pantryFromGroup('Protein Shake', [food('Milk', 171, 9, 268), food('Whey', 265, 50, 65), food('Strawberries', 49, 1, 139)])!;
    expect(g).toMatchObject({ name: 'Protein Shake', portion_g: 472, unit_name: 'serving', unit_g: 472, meals: ['snack'], source: 'ai' });
    expect(Math.round((g.kcal_100g * g.portion_g) / 100)).toBeCloseTo(485, -1);
    expect(Math.round((g.protein_100g * g.portion_g) / 100)).toBe(60);
  });

  it('still makes one serving when a food has no weight', () => {
    const g = pantryFromGroup('Beef mince w/ cheese', [food('Mince', 600, 50, 200), { ...food('Cheese', 133, 11, null), source: 'manual' as const }])!;
    expect(g.unit_name).toBe('serving');
    expect(g.unit_g).toBe(g.portion_g);
    expect(g.source).toBe('manual');
    expect(Math.round((g.kcal_100g * g.portion_g) / 100)).toBeCloseTo(733, -1);
  });

  it('has nothing to save for an empty group', () => {
    expect(pantryFromGroup('Empty', [])).toBeNull();
  });
});

describe('pantryClusters', () => {
  const e = (id: string, name: string, group_id: string | null = null, group_name: string | null = null) => ({ id, name, group_id, group_name });

  it('keeps a picked group together and other foods on their own', () => {
    const out = pantryClusters([e('a', 'Porridge'), e('m', 'Milk', 'g1', 'Protein Shake'), e('w', 'Whey', 'g1', 'Protein Shake'), e('b', 'Banana')]);
    expect(out.map((c) => [c.name, c.group, c.entries.map((x) => x.id)])).toEqual([
      ['Porridge', false, ['a']],
      ['Protein Shake', true, ['m', 'w']],
      ['Banana', false, ['b']],
    ]);
  });

  it('treats one food from a group as itself', () => {
    expect(pantryClusters([e('m', 'Milk', 'g1', 'Protein Shake')])).toEqual([{ key: 'm', name: 'Milk', entries: [e('m', 'Milk', 'g1', 'Protein Shake')], group: false }]);
  });

  it('makes everything one group when named', () => {
    const out = pantryClusters([e('m', 'Milk'), e('w', 'Whey')], 'Shake');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Shake', group: true });
  });
});
