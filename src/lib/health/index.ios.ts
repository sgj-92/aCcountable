// Apple Health (HealthKit) for iPhone: workouts and weight in; the day's food and weigh-ins out.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  deleteObjects,
  isHealthDataAvailableAsync,
  queryQuantitySamples,
  queryStatisticsForQuantity,
  queryWorkoutSamples,
  requestAuthorization,
  saveQuantitySample,
  WorkoutActivityType,
} from '@kingstinct/react-native-healthkit';

import { humanize, localDate } from '../health-sync-logic';
import type { HealthBridge, HealthDay } from './types';

const FOOD = [
  { id: 'HKQuantityTypeIdentifierDietaryEnergyConsumed', unit: 'kcal', key: 'kcal' },
  { id: 'HKQuantityTypeIdentifierDietaryProtein', unit: 'g', key: 'proteinG' },
  { id: 'HKQuantityTypeIdentifierDietaryCarbohydrates', unit: 'g', key: 'carbsG' },
  { id: 'HKQuantityTypeIdentifierDietaryFatTotal', unit: 'g', key: 'fatG' },
] as const;

/** What aCcountable wrote for a day, so it can be replaced rather than added to. */
const writtenKey = (date: string) => `health-written-${date}`;

export const health: HealthBridge = {
  name: 'Apple Health',
  available: () => isHealthDataAvailableAsync().catch(() => false),
  async connect() {
    if (!(await isHealthDataAvailableAsync().catch(() => false))) return false;
    // iOS doesn't say which permissions were granted (only that it asked); reads just come back empty.
    return requestAuthorization({
      toRead: [
        'HKWorkoutTypeIdentifier',
        'HKQuantityTypeIdentifierBodyMass',
        'HKQuantityTypeIdentifierActiveEnergyBurned',
        'HKQuantityTypeIdentifierStepCount',
      ],
      toShare: [...FOOD.map((f) => f.id), 'HKQuantityTypeIdentifierBodyMass'],
    });
  },
  async workouts(from, to) {
    const ws = await queryWorkoutSamples({ limit: 0, filter: { date: { startDate: from, endDate: to } } });
    return ws.map((w) => ({
      id: w.uuid,
      start: new Date(w.startDate),
      end: new Date(w.endDate),
      name: humanize(WorkoutActivityType[w.workoutActivityType] ?? 'other'),
      kcal: w.totalEnergyBurned?.quantity ?? null,
      // A workout's energy in HealthKit is active energy.
      kcalIsTotal: false,
    }));
  },
  async weights(from, to) {
    const samples = await queryQuantitySamples('HKQuantityTypeIdentifierBodyMass', {
      limit: 0,
      unit: 'kg',
      filter: { date: { startDate: from, endDate: to } },
    });
    return samples.map((s) => ({ at: new Date(s.startDate), kg: s.quantity, ours: s.metadata?.AccountableWeighIn != null }));
  },
  async steps(days) {
    const now = new Date();
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i + 1);
      // A statistics query merges iPhone and Watch without counting the same steps twice.
      const r = await queryStatisticsForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], {
        unit: 'count',
        filter: { date: { startDate: start, endDate: end } },
      }).catch(() => null);
      const steps = Math.round(r?.sumQuantity?.quantity ?? 0);
      if (steps > 0) out.push({ date: localDate(start), steps });
    }
    return out;
  },
  async writeDay(day: HealthDay) {
    const sig = JSON.stringify([day.kcal, day.proteinG, day.carbsG, day.fatG].map(Math.round));
    const prev = await AsyncStorage.getItem(writtenKey(day.date)).catch(() => null);
    const before = prev ? (JSON.parse(prev) as { sig: string; uuids: Record<string, string> }) : null;
    if (before?.sig === sig) return;
    // Replace the day's previous entries rather than adding to them.
    if (before) {
      for (const f of FOOD) {
        const uuid = before.uuids[f.id];
        if (uuid) await deleteObjects(f.id, { uuids: [uuid] }).catch(() => 0);
      }
    }
    const at = new Date(`${day.date}T12:00:00`);
    const uuids: Record<string, string> = {};
    for (const f of FOOD) {
      const value = Math.round(day[f.key] * 10) / 10;
      if (value <= 0) continue;
      const saved = await saveQuantitySample(f.id, f.unit, value, at, at, { AccountableDay: day.date });
      if (saved?.uuid) uuids[f.id] = saved.uuid;
    }
    await AsyncStorage.setItem(writtenKey(day.date), JSON.stringify({ sig, uuids })).catch(() => {});
  },
  canWriteWeight: true,
  async writeWeight(date, kg, at) {
    const saved = await saveQuantitySample('HKQuantityTypeIdentifierBodyMass', 'kg', kg, at, at, { AccountableWeighIn: date });
    return saved?.uuid ?? null;
  },
  async deleteWeight(id) {
    await deleteObjects('HKQuantityTypeIdentifierBodyMass', { uuids: [id] });
  },
};
export type * from './types';
