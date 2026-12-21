import { describe, expect, it } from '@jest/globals';

import { shapeFuel, type FuelDayInput } from '../fuel';
import { macroTargets } from '../nutrition';

const fuelModel = { proteinGPerKg: 1.8, fatPct: 25 };
const split = { ...fuelModel, macroSplit: { proteinPct: 30, carbsPct: 40, fatPct: 30 } };

describe('macro split', () => {
  it('fuel model: training adds only carbs', () => {
    const rest = macroTargets(2000, 2000, 100, fuelModel);
    const training = macroTargets(3000, 2000, 100, fuelModel);
    expect(training.fatG).toBeCloseTo(rest.fatG);
    expect(training.proteinG).toBeCloseTo(rest.proteinG);
    expect(training.carbsG - rest.carbsG).toBeCloseTo(250);
  });

  it('fixed split: each macro is its share of the day, so fat rises on training days', () => {
    const rest = macroTargets(2000, 2000, 100, split);
    expect(rest).toEqual({ proteinG: 150, carbsG: 200, fatG: 2000 * 0.3 / 9 });
    const training = macroTargets(3000, 2000, 100, split);
    expect(training.fatG).toBeCloseTo(100);
    expect(training.proteinG).toBeCloseTo(225);
    expect(training.proteinG * 4 + training.carbsG * 4 + training.fatG * 9).toBeCloseTo(3000);
  });

  it('caps a day where its carbs reach the ceiling, counting the split', () => {
    const W = 100;
    const days: FuelDayInput[] = Array.from({ length: 3 }, (_, i) => ({
      date: `2026-12-2${i + 1}`,
      base: 2000,
      training: i === 0 ? 2000 : 0,
      trainingMin: i === 0 ? 60 : 0,
      proteinG: 0,
      fatG: 0,
      carbShare: 0.4,
    }));
    // 60 min → 4.25 g/kg = 425 g carbs = 1700 kcal of carbs = 4250 kcal at 40% carbs: no cap at 4000.
    expect(shapeFuel(days, W)[0].overCeiling).toBe(0);
    // A bigger day goes over it, and what's over moves on.
    days[0].training = 3600; // a quarter (900) goes to tomorrow; 2000 + 2700 is over 4250
    const out = shapeFuel(days, W);
    expect(Math.round(days[0].base + out[0].fuel)).toBeLessThanOrEqual(4250);
    expect(out[0].overCeiling).toBeLessThan(0);
  });
});
