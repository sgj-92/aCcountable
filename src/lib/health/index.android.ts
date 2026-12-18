// Health Connect for Android: workouts and weight in, the day's food out.
import {
  aggregateRecord,
  ExerciseType,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  insertRecords,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';

import { humanize, localDate } from '../health-sync-logic';
import type { HealthBridge, HealthDay } from './types';

const PERMISSIONS = [
  { accessType: 'read', recordType: 'ExerciseSession' },
  { accessType: 'read', recordType: 'TotalCaloriesBurned' },
  { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
  { accessType: 'read', recordType: 'Weight' },
  // Steps: add { read, Steps } here with android.permission.health.READ_STEPS in app.json (a new
  // native build); until then steps() finds no permission and reads nothing.
  { accessType: 'write', recordType: 'Nutrition' },
] as const;

const EXERCISE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(ExerciseType).map(([name, code]) => [code as number, humanize(name)]),
);

let ready: Promise<boolean> | null = null;
const init = () => (ready ??= initialize().catch(() => false));

const range = (from: Date, to: Date) => ({ operator: 'between' as const, startTime: from.toISOString(), endTime: to.toISOString() });

export const health: HealthBridge = {
  name: 'Health Connect',
  async available() {
    const status = await getSdkStatus().catch(() => SdkAvailabilityStatus.SDK_UNAVAILABLE);
    return status === SdkAvailabilityStatus.SDK_AVAILABLE;
  },
  async connect() {
    if (!(await this.available()) || !(await init())) return false;
    await requestPermission(PERMISSIONS.map((p) => ({ ...p })));
    const granted = await getGrantedPermissions().catch(() => []);
    return granted.some((g) => 'recordType' in g && g.recordType === 'ExerciseSession');
  },
  async workouts(from, to) {
    if (!(await init())) return [];
    const { records } = await readRecords('ExerciseSession', { timeRangeFilter: range(from, to) });
    const out = [];
    for (const r of records) {
      const window = range(new Date(r.startTime), new Date(r.endTime));
      // Total energy for the session when Health Connect has it; otherwise active energy.
      const total = await aggregateRecord({ recordType: 'TotalCaloriesBurned', timeRangeFilter: window }).catch(() => null);
      const totalKcal = total?.ENERGY_TOTAL?.inKilocalories ?? 0;
      const active = totalKcal > 0 ? null : await aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: window }).catch(() => null);
      const activeKcal = active?.ACTIVE_CALORIES_TOTAL?.inKilocalories ?? 0;
      out.push({
        id: r.metadata?.id ?? `${r.startTime}-${r.exerciseType}`,
        start: new Date(r.startTime),
        end: new Date(r.endTime),
        name: r.title?.trim() || EXERCISE_NAMES[r.exerciseType] || 'Workout',
        kcal: totalKcal > 0 ? totalKcal : activeKcal > 0 ? activeKcal : null,
        kcalIsTotal: totalKcal > 0,
      });
    }
    return out;
  },
  async weights(from, to) {
    if (!(await init())) return [];
    const { records } = await readRecords('Weight', { timeRangeFilter: range(from, to) });
    return records.map((r) => ({ at: new Date(r.time), kg: r.weight.inKilograms }));
  },
  async steps(days) {
    if (!(await init())) return [];
    // Builds before step access was added don't have the permission: nothing to read.
    const granted = await getGrantedPermissions().catch(() => []);
    if (!granted.some((g) => 'recordType' in g && g.recordType === 'Steps')) return [];
    const now = new Date();
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i + 1);
      // Aggregating removes steps counted by both a phone and a watch.
      const r = await aggregateRecord({ recordType: 'Steps', timeRangeFilter: range(start, end) }).catch(() => null);
      const steps = Math.round(r?.COUNT_TOTAL ?? 0);
      if (steps > 0) out.push({ date: localDate(start), steps });
    }
    return out;
  },
  async writeDay(day: HealthDay) {
    if (!(await init())) return;
    const at = new Date(`${day.date}T12:00:00`);
    // The same client record id each time, with a newer version, replaces the day's entry.
    await insertRecords([
      {
        recordType: 'Nutrition',
        startTime: at.toISOString(),
        endTime: new Date(at.getTime() + 60_000).toISOString(),
        name: 'aCcountable · day total',
        mealType: 0,
        energy: { value: Math.max(0, day.kcal), unit: 'kilocalories' },
        protein: { value: Math.max(0, day.proteinG), unit: 'grams' },
        totalCarbohydrate: { value: Math.max(0, day.carbsG), unit: 'grams' },
        totalFat: { value: Math.max(0, day.fatG), unit: 'grams' },
        metadata: { clientRecordId: `accountable-day-${day.date}`, clientRecordVersion: Date.now() },
      },
    ]);
  },
  // Needs the Health Connect weight-write permission, which means a new build.
  canWriteWeight: false,
  writeWeight: async () => null,
  deleteWeight: async () => {},
};
export type * from './types';
