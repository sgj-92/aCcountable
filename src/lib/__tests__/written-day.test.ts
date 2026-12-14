import { describe, expect, it } from '@jest/globals';

import { CLASSIC_SLOTS, numberedSlots } from '../meals';
import { parseWrittenDay, usualMinutes } from '../written-day';

describe('parseWrittenDay', () => {
  const numbered = [...numberedSlots(4), { key: 'meal5' as const, label: 'Snacks' }];

  it('puts labelled lines in their meal, a food per entry', () => {
    const out = parseWrittenDay('Meal 1: 3 eggs, toast + butter\nSnacks: 2 gluten free muffins', numbered);
    expect(out).toEqual([
      { meal: 'breakfast', minutes: 480, foods: ['3 eggs', 'Toast', 'Butter'] },
      { meal: 'meal5', minutes: 1200, foods: ['2 gluten free muffins'] },
    ]);
  });

  it('matches everyday words to your meals and keeps times given', () => {
    const out = parseWrittenDay('- breakfast: porridge\n1:15pm chicken wrap, apple\nDinner: steak; chips.', CLASSIC_SLOTS);
    expect(out.map((m) => [m.meal, m.minutes, m.foods])).toEqual([
      ['breakfast', 480, ['Porridge']],
      ['lunch', 795, ['Chicken wrap', 'Apple']],
      ['dinner', 1110, ['Steak', 'Chips']],
    ]);
  });

  it('gives unlabelled lines the next meal along, and skips blank ones', () => {
    const out = parseWrittenDay('oats\n\nsalmon salad\n08:30 coffee', numbered);
    expect(out.map((m) => m.meal)).toEqual(['breakfast', 'lunch', 'breakfast']);
    expect(out[2].minutes).toBe(510);
  });

  it('keeps "and" dishes whole and gives meal words their usual time', () => {
    const out = parseWrittenDay('13:00 salad\nDinner: fish and chips, mac & cheese', numbered);
    expect(out[1]).toEqual({ meal: 'dinner', minutes: 1110, foods: ['Fish and chips', 'Mac & cheese'] });
  });

  it('spreads numbered meals over the day', () => {
    expect([0, 1, 2, 3, 4].map((i) => usualMinutes(numbered, i))).toEqual([480, 660, 840, 1020, 1200]);
  });
});
