/**
 * The pure parts of linking with Apple Health / Health Connect: turning Health's workouts into
 * the app's workout history, choosing which weigh-ins to add and which sessions to create.
 */
import type { TrainingSession } from './api';
import type { HealthWeight, HealthWorkout } from './health/types';
import { mapWhoopActivity, type WhoopWorkout } from './whoop';

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "YYYY-MM-DD HH:MM:SS" in local time, as the WHOOP history stores starts. */
export const localStamp = (d: Date) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/**
 * Health's workouts as workout-history rows (total calories, as WHOOP reports them). Active-only
 * calories get the resting burn for the workout's length added back. Workouts with no calories or
 * under 5 minutes are left out of the history.
 */
export function toWorkoutRows(workouts: HealthWorkout[], bmr: number): (WhoopWorkout & { healthId: string })[] {
  return workouts
    .map((w) => {
      const minutes = Math.max(0, (w.end.getTime() - w.start.getTime()) / 60000);
      if (w.kcal == null || w.kcal <= 0 || minutes < 5) return null;
      const kcal = w.kcalIsTotal ? w.kcal : w.kcal + (bmr / 1440) * minutes;
      return {
        healthId: w.id,
        startedAt: localStamp(w.start),
        date: localDate(w.start),
        activityName: w.name.slice(0, 80),
        activity: mapWhoopActivity(w.name),
        durationMin: Math.round(minutes),
        kcal: Math.round(kcal),
        strain: null,
        avgHr: null,
      };
    })
    .filter((r): r is NonNullable<typeof r> => !!r);
}

/** The latest Health weight for each day that has no weigh-in yet (sane values only). */
export function weighInsToAdd(weights: HealthWeight[], have: Set<string>): { date: string; kg: number }[] {
  const latest = new Map<string, HealthWeight>();
  for (const w of weights) {
    if (!(w.kg >= 30 && w.kg <= 300)) continue;
    const d = localDate(w.at);
    if (have.has(d)) continue;
    const prev = latest.get(d);
    if (!prev || w.at > prev.at) latest.set(d, w);
  }
  return [...latest.entries()]
    .map(([date, w]) => ({ date, kg: Math.round(w.kg * 100) / 100 }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Workouts from the last few days with nothing planned for them become sessions. Skipped when
 * the day already has a session of that activity (planned ones were matched already; this
 * catches ones confirmed earlier, e.g. by a WHOOP import).
 */
export function sessionsToAdd(
  rows: WhoopWorkout[],
  sessions: Pick<TrainingSession, 'date' | 'activity'>[],
  today: string,
  days = 3,
): WhoopWorkout[] {
  const earliest = new Date(`${today}T00:00:00`);
  earliest.setDate(earliest.getDate() - (days - 1));
  const from = localDate(earliest);
  const taken = sessions.map((s) => `${s.date}|${s.activity}`);
  const out: WhoopWorkout[] = [];
  for (const r of rows) {
    if (r.date < from || r.date > today) continue;
    const key = `${r.date}|${r.activity}`;
    const i = taken.indexOf(key);
    if (i !== -1) {
      taken.splice(i, 1);
      continue;
    }
    out.push(r);
  }
  return out;
}

/**
 * Workouts not already behind a confirmed session (same day and the same calories), so one workout
 * never confirms two sessions.
 */
export function unusedWorkouts<W extends { date: string; kcal: number }>(
  rows: W[],
  confirmed: Pick<TrainingSession, 'date' | 'actual_kcal'>[],
): W[] {
  const taken = confirmed.map((s) => `${s.date}|${s.actual_kcal}`);
  return rows.filter((r) => {
    const i = taken.indexOf(`${r.date}|${Math.round(r.kcal)}`);
    if (i === -1) return true;
    taken.splice(i, 1);
    return false;
  });
}

/** "High Intensity Interval Training" from "highIntensityIntervalTraining" or "HIGH_INTENSITY_INTERVAL_TRAINING". */
export function humanize(key: string): string {
  const words = key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  return words.replace(/\b\w/g, (c) => c.toUpperCase());
}
