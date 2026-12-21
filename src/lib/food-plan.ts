/** The day's food plan as meals to log: groups of planned foods with a name and time. */
import type { MealTime } from './meal-times';
import type { MealSlot } from './meals';
import { fallbackLabel } from './meals';
import type { PlanMeal } from './plan-meals';
import type { PlanItem } from './plans';

export interface FoodPlanGroup {
  meal: string;
  name: string;
  minutes: number | null;
  foods: { item: PlanItem; grams: number }[];
  kcal: number;
  /** Planned in Ledger's Food Plan. */
  fromLedger: boolean;
}

/**
 * Planned foods not eaten yet, by meal: named and timed as planned (Ledger's line), else by your
 * meal's name and its time around training. Timed meals first, in time order; then the rest in
 * your meal order.
 */
export function foodPlanGroups(
  open: { item: PlanItem; grams: number }[],
  planMeals: PlanMeal[],
  slots: MealSlot[],
  times: Record<string, MealTime> | null,
): FoodPlanGroup[] {
  const order = (k: string) => {
    const i = slots.findIndex((s) => s.key === k);
    return i === -1 ? 99 : i;
  };
  const keys = [...new Set(open.map((p) => p.item.meal as string))];
  return keys
    .map((meal) => {
      const pm = planMeals.find((m) => m.meal === meal);
      const foods = open.filter((p) => p.item.meal === meal);
      return {
        meal,
        name: pm?.name ?? slots.find((s) => s.key === meal)?.label ?? fallbackLabel(meal),
        minutes: pm?.minutes ?? times?.[meal]?.minutes ?? null,
        foods,
        kcal: Math.round(foods.reduce((t, p) => t + (p.item.kcal_100g * p.grams) / 100, 0)),
        fromLedger: !!pm?.ledger_line_id,
      };
    })
    .sort((a, b) => (a.minutes ?? 10_000 + order(a.meal)) - (b.minutes ?? 10_000 + order(b.meal)));
}
