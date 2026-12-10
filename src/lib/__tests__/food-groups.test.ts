import { describe, expect, it } from '@jest/globals';

import type { FoodEntry } from '../api';
import { foodUnits, moveKey, suggestGroupName, unitKey, unitName } from '../food-groups';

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

  it('puts foods dragged into place first, by position, then the rest as logged', () => {
    const at = (e: FoodEntry, position: number | null) => ({ ...e, position });
    const units = foodUnits([
      at(f('1', 'Orange'), 1),
      at(f('2', 'Beef mince', ['g1', 'Beef Mince w/ Broccoli']), 0),
      at(f('3', 'Yoghurt'), null),
      at(f('4', 'Broccoli', ['g1', 'Beef Mince w/ Broccoli']), 0),
    ]);
    expect(units.map(unitName)).toEqual(['Beef Mince w/ Broccoli', 'Orange', 'Yoghurt']);
    expect(units.map(unitKey)).toEqual(['g1', '1', '3']);
  });

  it('moves a key to a new place', () => {
    expect(moveKey(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveKey(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });

  it('suggests a name from the foods', () => {
    expect(suggestGroupName(['Espresso (double shot, Native Blend)', 'Barista oat milk, steamed'])).toBe('Espresso + Barista oat milk');
  });
});
