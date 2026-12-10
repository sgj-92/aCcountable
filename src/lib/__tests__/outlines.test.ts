import { describe, expect, it } from '@jest/globals';

import { foodsLeft, parseOutline } from '../outline-logic';

describe('parseOutline', () => {
  it('reads one meal per line: a label and its foods', () => {
    expect(parseOutline('Breakfast: oats, whey, blueberries\nLunch: chicken, rice, broccoli and olive oil\n\n')).toEqual([
      { name: 'Breakfast', foods: ['oats', 'whey', 'blueberries'], time: null },
      { name: 'Lunch', foods: ['chicken', 'rice', 'broccoli', 'olive oil'], time: null },
    ]);
  });

  it('names a meal by its foods when there is no label, and takes a leading time', () => {
    expect(parseOutline('- 12:30 beef mince, rice & cheese\nLatte w/ oat milk\n19.00 Dinner: salmon + potatoes\nProtein shake')).toEqual([
      { name: 'Beef mince, rice & cheese', foods: ['beef mince', 'rice', 'cheese'], time: 750 },
      { name: 'Latte w/ oat milk', foods: ['Latte', 'oat milk'], time: null },
      { name: 'Dinner', foods: ['salmon', 'potatoes'], time: 1140 },
      { name: 'Protein shake', foods: [], time: null },
    ]);
  });
});

describe('foodsLeft', () => {
  it('ticks off listed foods by a shared word, each logged food once', () => {
    expect(
      foodsLeft(['chicken', 'rice', 'broccoli', 'olive oil'], [{ name: 'Chicken breast, grilled' }, { name: 'Basmati rice (cooked)' }]),
    ).toEqual(['broccoli', 'olive oil']);
    expect(foodsLeft(['eggs', 'egg whites'], [{ name: 'Egg, whole' }])).toEqual(['egg whites']);
  });
});
