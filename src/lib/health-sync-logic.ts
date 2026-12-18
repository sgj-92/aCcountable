/**
 * The pure parts of linking with Apple Health / Health Connect: turning Health's workouts into
 * the app's workout history, choosing which weigh-ins to add and which sessions to create.
 */
import type { TrainingSession } from './api';
import type { HealthWeight, HealthWorkout } from './health/types';
import type { Activity } from './nutrition';
import { mapWhoopActivity, type WhoopWorkout } from './whoop';

/**
 * A Health workout's activity. Watches log sports they don't know as "Other" (padel on an Apple
 * Watch), so once you've used Other for something, Other counts as that (otherAs).
 */
export function healthActivity(name: string, otherAs?: Activity | null): Activity {
  const a = mapWhoopActivity(name);
  return a === 'other' && otherAs ? otherAs : a;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "YYYY-MM-DD HH:MM:SS" in local time, as the WHOOP history stores starts. */
export const localStamp = (d: Date) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/**
 * Health's workouts as workout-history rows (total calories, as WHOOP reports them). Active-only
 * calories get the resting burn for the workout's length added back. Workouts with no calories or
 * under 5 minutes are left out of the history.
 */
export function toWorkoutRows(
  workouts: HealthWorkout[],
  bmr: number,
  otherAs?: Activity | null,
): (WhoopWorkout & { healthId: string })[] {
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
        activity: healthActivity(w.name, otherAs),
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
    // Never read back a weigh-in aCcountable wrote (one deleted here would come straight back).
    if (w.ours || !(w.kg >= 30 && w.kg <= 300)) continue;
    const d = localDate(w.at);
    if (have.has(d)) continue;
    const prev = latest.get(d);
    if (!prev || w.at > prev.at) latest.set(d, w);
  }
  return [...latest.entries()]
    .map(([date, w]) => ({ date, kg: Math.round(w.kg * 100) / 100 }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** A weigh-in written to Health (or one that came from it), by date. */
export interface WrittenWeight {
  kg: number;
  /** The Health sample aCcountable wrote; absent when the weight was already in Health. */
  id?: string;
}

/**
 * Weigh-ins to write to Health, and samples to take back out. A weigh-in is written when it's
 * new or its weight changed since it was written, unless Health already has that weight that day
 * (it came from Health, or a scale got there first). A sample aCcountable wrote goes when its
 * weigh-in was deleted or changed. Only days from `since` on are looked at.
 */
export function weightsToWrite(
  weighIns: { date: string; kg: number }[],
  written: Record<string, WrittenWeight>,
  inHealth: HealthWeight[],
  since: string,
): { write: { date: string; kg: number }[]; remove: { date: string; id: string }[]; known: Record<string, WrittenWeight> } {
  const close = (a: number, b: number) => Math.abs(a - b) < 0.05;
  const known: Record<string, WrittenWeight> = {};
  for (const [d, w] of Object.entries(written)) if (d >= since) known[d] = w;
  const write: { date: string; kg: number }[] = [];
  const remove: { date: string; id: string }[] = [];
  const logged = new Map(weighIns.filter((w) => w.date >= since).map((w) => [w.date, Math.round(w.kg * 100) / 100]));
  for (const [date, prev] of Object.entries(known)) {
    const kg = logged.get(date);
    if (kg != null && close(kg, prev.kg)) continue;
    if (prev.id) remove.push({ date, id: prev.id });
    delete known[date];
  }
  for (const [date, kg] of logged) {
    if (known[date]) continue;
    if (inHealth.some((h) => !h.ours && localDate(h.at) === date && close(h.kg, kg))) known[date] = { kg };
    else write.push({ date, kg });
  }
  write.sort((a, b) => a.date.localeCompare(b.date));
  return { write, remove, known };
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

/** A day's Health workout (calories null when Health has none), and the session already logged for it. */
export interface DayWorkout {
  healthId: string;
  startedAt: string;
  date: string;
  activityName: string;
  activity: WhoopWorkout['activity'];
  durationMin: number;
  kcal: number | null;
  loggedAs: string | null;
}

/**
 * One day's Health workouts for picking in Add session, paired with the sessions already logged
 * that day: a session whose actual calories or start time match (and isn't paired already) is
 * that workout's. Unlike the history, workouts with no calories are kept (time and length still help).
 */
export function pairDayWorkouts(
  workouts: HealthWorkout[],
  bmr: number,
  date: string,
  sessions: Pick<TrainingSession, 'id' | 'date' | 'actual_kcal' | 'start_time'>[],
  otherAs?: Activity | null,
): DayWorkout[] {
  const free = [...sessions];
  return workouts
    .filter((w) => localDate(w.start) === date && w.end.getTime() - w.start.getTime() >= 60_000)
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((w) => {
      const minutes = (w.end.getTime() - w.start.getTime()) / 60000;
      const kcal = w.kcal == null || w.kcal <= 0 ? null : Math.round(w.kcalIsTotal ? w.kcal : w.kcal + (bmr / 1440) * minutes);
      const startedAt = localStamp(w.start);
      const start = startedAt.slice(11, 16);
      const i = free.findIndex(
        (s) =>
          s.date === date &&
          ((kcal != null && s.actual_kcal != null && Math.abs(s.actual_kcal - kcal) <= 1) || s.start_time?.slice(0, 5) === start),
      );
      return {
        healthId: w.id,
        startedAt,
        date,
        activityName: w.name.slice(0, 80),
        activity: healthActivity(w.name, otherAs),
        durationMin: Math.max(1, Math.round(minutes)),
        kcal,
        loggedAs: i === -1 ? null : free.splice(i, 1)[0].id,
      };
    });
}

/**
 * Planned sessions no workout of their type matched take an "Other" workout from the same day
 * (the closest in length): the watch logged the sport it didn't know as Other.
 */
export function matchOtherWorkouts<S extends Pick<TrainingSession, 'id' | 'date' | 'activity' | 'duration_min'>>(
  workouts: WhoopWorkout[],
  sessions: S[],
): { session: S; workout: WhoopWorkout }[] {
  const used = new Set<string>();
  const out: { session: S; workout: WhoopWorkout }[] = [];
  for (const s of sessions) {
    if (s.activity === 'other') continue;
    const best = workouts
      .filter((w) => w.date === s.date && w.activity === 'other' && !used.has(w.startedAt))
      .sort((a, b) => Math.abs(a.durationMin - s.duration_min) - Math.abs(b.durationMin - s.duration_min))[0];
    if (best) {
      used.add(best.startedAt);
      out.push({ session: s, workout: best });
    }
  }
  return out;
}

type MergeSession = Pick<
  TrainingSession,
  'id' | 'date' | 'activity' | 'duration_min' | 'actual_kcal' | 'actual_duration_min' | 'start_time' | 'notes'
>;

/**
 * One workout counted twice, to tidy up:
 * - a session the sync added for an "Other" workout, on a day whose planned session (padel, say)
 *   is still an estimate: the planned one takes its actual burn, length and start, and it goes;
 * - two sessions on a day with the same actual burn and start (the same workout): one goes,
 *   keeping the one that isn't "Other".
 */
export function duplicateSessions<S extends MergeSession>(
  sessions: S[],
  addedNote: string,
): { keep: S; drop: S; confirm: boolean }[] {
  const out: { keep: S; drop: S; confirm: boolean }[] = [];
  const gone = new Set<string>();
  const start = (s: S) => s.start_time?.slice(0, 5) ?? null;
  // Same workout twice.
  for (const a of sessions) {
    if (gone.has(a.id) || a.actual_kcal == null) continue;
    for (const b of sessions) {
      if (b === a || gone.has(b.id) || b.date !== a.date || b.actual_kcal == null) continue;
      if (Math.abs(b.actual_kcal - a.actual_kcal) > 1 || start(a) == null || start(a) !== start(b)) continue;
      const [keep, drop] = a.activity === 'other' && b.activity !== 'other' ? [b, a] : [a, b];
      gone.add(drop.id);
      out.push({ keep, drop, confirm: false });
      if (drop === a) break;
    }
  }
  // An added "Other" session beside a planned one still waiting for its workout.
  const added = sessions.filter(
    (s) => !gone.has(s.id) && s.activity === 'other' && s.actual_kcal != null && s.notes?.trim() === addedNote,
  );
  const waiting = sessions.filter((s) => !gone.has(s.id) && s.actual_kcal == null && s.activity !== 'other');
  for (const a of added) {
    const minutes = a.actual_duration_min ?? a.duration_min;
    const i = waiting
      .map((s, j) => ({ s, j }))
      .filter(({ s }) => s.date === a.date)
      .sort((x, y) => Math.abs(x.s.duration_min - minutes) - Math.abs(y.s.duration_min - minutes))[0]?.j;
    if (i == null) continue;
    const [keep] = waiting.splice(i, 1);
    gone.add(a.id);
    out.push({ keep, drop: a, confirm: true });
  }
  return out;
}
