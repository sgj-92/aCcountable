import { describe, expect, it } from '@jest/globals';

import type { FoodEntry } from '../api';
import { foodUnits, suggestGroupName, unitName } from '../food-groups';

const f = (id: string, name: string, group?: [string, string]): FoodEntry =>
  ({ id, name, kcal: 10, group_id: group?.[0] ?? null, group_name: group?.[1] ?? null }) as unknown as FoodEntry;

describe('food groups', () => {
  it('gathers a group where its first food is, keeping the rest in order', () => {
    const units = foodUnits([
      f('1', 'Espresso', ['g1', 'Latte w/ oat milk']),
      f('2', 'Banana'),
      f('3', 'Barista oat milk', ['g1', 'Latte w/ oat milk']),
      f('4', 'Toast'),
    ]);
    expect(units.map(unitName)).toEqual(['Latte w/ oat milk', 'Banana', 'Toast']);
    expect(units[0].kind === 'group' && units[0].entries.map((e) => e.id)).toEqual(['1', '3']);
  });

  it('suggests a name from the foods', () => {
    expect(suggestGroupName(['Espresso (double shot, Native Blend)', 'Barista oat milk, steamed'])).toBe('Espresso + Barista oat milk');
  });
});
