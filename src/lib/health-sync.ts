/**
 * Linking with Apple Health (iPhone) / Health Connect (Android). See health-sync-logic.ts for
 * the rules; this file runs them against the app's data.
 *
 * - Workouts in: kept as workout history (personal burn rates), they confirm the planned session
 *   they match with its actual calories, and recent ones with nothing planned become sessions.
 * - Weight in: fills days with no weigh-in yet; the profile weight follows the trend.
 * - Steps in: the last week's, for your groups.
 * - Food out: each day's calories and macros, replaced whenever they change.
 * - Weigh-ins out (Apple Health): those logged here or in Ledger, kept in step when changed or deleted.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  confirmSession,
  deleteSession,
  listSessions,
  listUnconfirmedSessions,
  listWeighIns,
  saveSession,
  saveWeighIn,
  updateProfile,
  upsertWhoopWorkouts,
  type Profile,
} from './api';
import { addDays, today } from './dates';
import { saveSteps } from './groups';
import { pushStepsToLedger } from './ledger-push';
import { supabase } from './supabase';
import { health, type HealthDay } from './health';
import {
  duplicateSessions,
  localDate,
  matchOtherWorkouts,
  pairDayWorkouts,
  sessionsToAdd,
  toWorkoutRows,
  unusedWorkouts,
  weighInsToAdd,
  weightsToWrite,
  type DayWorkout,
  type WrittenWeight,
} from './health-sync-logic';
import { ACTIVITY_LABELS, bmr, type Activity } from './nutrition';
import { statsFor } from './targets';
import { officialOnly, weightTrend } from './weight';
import { matchToSessions } from './whoop';

const ENABLED = 'health-enabled';
/**
 * The account Health is linked for. Health belongs to the phone, and you can switch accounts on
 * it: only this account reads from or writes to Health, so another account (a test or coach one)
 * never gets your workouts, steps and weigh-ins.
 */
const OWNER = 'health-owner';
const LAST_SYNC = 'health-last-sync';
const PROCESSED = 'health-processed';
const OTHER_AS = 'health-other-as';
const STEPS_ASKED = 'health-steps-asked';
/** Weigh-ins written to Health, by date (see weightsToWrite). */
const WEIGHTS_WRITTEN = 'health-weights-written';
/** Linked before weigh-ins were written: asked once more for access. */
const WEIGHT_ASKED = 'health-weight-write-asked';
/** How far back weigh-ins are kept in step with Health. */
const WEIGHT_DAYS = 30;
/** Don't read Health more often than this, unless asked. */
const MIN_GAP_MS = 10 * 60 * 1000;

export const healthName = health.name;
/** Weigh-ins go to Health too (Apple Health only, for now). */
export const healthWritesWeight = health.canWriteWeight;

const currentUserId = async () => (await supabase.auth.getSession()).data.session?.user.id ?? null;

export async function healthEnabled(): Promise<boolean> {
  if (!health.name) return false;
  const [[, on], [, owner]] = await AsyncStorage.multiGet([ENABLED, OWNER]).catch(() => [
    [ENABLED, null],
    [OWNER, null],
  ]);
  if (on !== '1') return false;
  const me = await currentUserId();
  if (!me) return false;
  // Linked before accounts could be switched: it belongs to whoever is signed in now.
  if (!owner) {
    await AsyncStorage.setItem(OWNER, me).catch(() => {});
    return true;
  }
  return owner === me;
}

export async function lastHealthSync(): Promise<Date | null> {
  const v = await AsyncStorage.getItem(LAST_SYNC).catch(() => null);
  return v ? new Date(v) : null;
}

/** What Health's "Other" workouts count as (padel, say), learned when you use one for a session. */
export async function getOtherAs(): Promise<Activity | null> {
  const v = await AsyncStorage.getItem(OTHER_AS).catch(() => null);
  return v && v in ACTIVITY_LABELS && v !== 'other' ? (v as Activity) : null;
}

export async function setOtherAs(activity: Activity | null): Promise<void> {
  if (activity && activity !== 'other') await AsyncStorage.setItem(OTHER_AS, activity).catch(() => {});
  else await AsyncStorage.removeItem(OTHER_AS).catch(() => {});
}

/** Remembers what Other means, the first time it's used for something. */
async function learnOtherAs(activity: Activity) {
  if (activity !== 'other' && !(await getOtherAs())) await setOtherAs(activity);
}

/** Asks for access and turns the link on. False if Health isn't there or access wasn't given. */
export async function connectHealth(): Promise<boolean> {
  if (!(await health.available())) return false;
  const ok = await health.connect();
  if (!ok) return false;
  const me = await currentUserId();
  const owner = await AsyncStorage.getItem(OWNER).catch(() => null);
  // Linked for a different account now: start its sync afresh.
  if (owner && owner !== me) await AsyncStorage.multiRemove([LAST_SYNC, PROCESSED, WEIGHTS_WRITTEN]).catch(() => {});
  await AsyncStorage.multiSet([[ENABLED, '1'], [STEPS_ASKED, '1'], [WEIGHT_ASKED, '1'], [OWNER, me ?? '']]).catch(() => {});
  return true;
}

/** Saves the last week's steps (for your groups). Quiet when Health isn't linked or has none. */
export async function syncSteps(): Promise<number> {
  if (!(await healthEnabled())) return 0;
  const steps = await health.steps(7).catch(() => []);
  if (!steps.length) return 0;
  const changed = await saveSteps(steps).catch(() => [] as string[]);
  // Ledger's step challenge: today's goes again each time its count rises.
  if (changed.length) await pushStepsToLedger(changed).catch(() => {});
  return steps.length;
}

/**
 * Health linked before steps were read: asks once more (the system sheet lists only what's new),
 * then saves the steps. Nothing happens if Health isn't linked or it has asked before.
 */
export async function askForSteps(): Promise<void> {
  if (!(await healthEnabled())) return;
  if ((await AsyncStorage.getItem(STEPS_ASKED).catch(() => null)) !== '1') {
    await AsyncStorage.setItem(STEPS_ASKED, '1').catch(() => {});
    await health.connect().catch(() => false);
  }
  await syncSteps();
}

export async function disconnectHealth(): Promise<void> {
  await AsyncStorage.multiRemove([ENABLED, LAST_SYNC]).catch(() => {});
}

/**
 * The workouts Health has for one day, each with the session already logged for it (if any).
 * Null when Health isn't linked.
 */
export async function healthWorkoutsOn(profile: Profile, date: string): Promise<DayWorkout[] | null> {
  if (!(await healthEnabled())) return null;
  const [y, m, d] = date.split('-').map(Number);
  const stats = statsFor(profile, date);
  const [workouts, sessions, otherAs] = await Promise.all([
    health.workouts(new Date(y, m - 1, d), new Date(y, m - 1, d + 1)),
    listSessions(date, date),
    getOtherAs(),
  ]);
  return pairDayWorkouts(workouts, stats ? bmr(stats) : 1800, date, sessions, otherAs);
}

export interface HealthSyncResult {
  workouts: number;
  confirmed: number;
  added: number;
  /** Workouts that were counted twice, tidied into one session. */
  merged: number;
  weighIns: number;
}

let running: Promise<HealthSyncResult | null> | null = null;

/** Reads new workouts and weights from Health. Null when it's off or ran recently. */
export function syncHealth(profile: Profile, force = false): Promise<HealthSyncResult | null> {
  return (running ??= run(profile, force).finally(() => {
    running = null;
  }));
}

async function run(profile: Profile, force: boolean): Promise<HealthSyncResult | null> {
  if (!(await healthEnabled())) return null;
  const last = await lastHealthSync();
  const now = new Date();
  if (!force && last && now.getTime() - last.getTime() < MIN_GAP_MS) return null;
  // First time: the last 30 days; then from a little before the last sync (late-arriving data).
  const from = last ? new Date(last.getTime() - 2 * 86_400_000) : new Date(now.getTime() - 30 * 86_400_000);
  const result: HealthSyncResult = { workouts: 0, confirmed: 0, added: 0, merged: 0, weighIns: 0 };
  const day = today();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const since = localDate(weekAgo);

  // ── one workout counted twice (an "Other" one beside the planned session it was) ──
  for (const d of duplicateSessions(await listSessions(since, day), `From ${health.name}`)) {
    if (d.confirm) {
      await confirmSession(d.keep.id, d.drop.actual_kcal!, d.drop.actual_duration_min ?? d.drop.duration_min, d.drop.start_time ?? null);
      await learnOtherAs(d.keep.activity);
    }
    await deleteSession(d.drop.id);
    result.merged++;
  }

  // ── workouts ──
  const stats = statsFor(profile, day);
  // Always at least the last week, so sessions still waiting to be confirmed find their workout.
  const rows = toWorkoutRows(await health.workouts(from < weekAgo ? from : weekAgo, now), stats ? bmr(stats) : 1800, await getOtherAs());
  const processed = new Set<string>(JSON.parse((await AsyncStorage.getItem(PROCESSED).catch(() => null)) ?? '[]'));
  const fresh = rows.filter((r) => !processed.has(r.healthId));
  if (rows.length) {
    await upsertWhoopWorkouts(
      rows.map((r) => ({
        started_at: r.startedAt,
        date: r.date,
        activity_name: r.activityName,
        activity: r.activity,
        duration_min: r.durationMin,
        kcal: r.kcal,
        strain: null,
        avg_hr: null,
      })),
    );
    result.workouts = fresh.length;
  }
  // Every session of the last week still waiting to be confirmed gets the actual burn of the
  // workout that matches it (not just newly arrived ones: a session planned after its workout
  // synced, or one a workout couldn't match before, is picked up too)…
  let matches: { sessionId: string; workout: { startedAt: string } }[] = [];
  if (rows.length) {
    const unconfirmed = await listUnconfirmedSessions(since, day);
    if (unconfirmed.length) {
      const confirmed = (await listSessions(since, day)).filter((s) => s.actual_kcal != null);
      const open = unusedWorkouts(rows, confirmed);
      const found = matchToSessions(open, unconfirmed, { anyName: true });
      // Still waiting (padel, say) with only an "Other" workout that day: that's it. Remember it.
      const taken = new Set(found.map((m) => m.workout.startedAt));
      for (const m of matchOtherWorkouts(
        open.filter((w) => !taken.has(w.startedAt)),
        unconfirmed.filter((s) => !found.some((f) => f.sessionId === s.id)),
      )) {
        found.push({ sessionId: m.session.id, workout: m.workout });
        await learnOtherAs(m.session.activity);
      }
      // …and its real start time, so the meals around it move to fit.
      for (const m of found) {
        await confirmSession(m.sessionId, m.workout.kcal, Math.round(m.workout.durationMin), m.workout.startedAt.slice(11, 16));
      }
      matches = found;
      result.confirmed = found.length;
    }
  }
  if (fresh.length) {
    // Recent workouts with nothing planned become sessions (unless the day has that activity already).
    const matched = new Set(matches.map((m) => m.workout.startedAt));
    // A session marked as didn't happen doesn't stand in for a workout that did.
    const existing = (await listSessions(addDays(day, -2), day)).filter((s) => !s.missed);
    const add = sessionsToAdd(
      fresh.filter((r) => !matched.has(r.startedAt)),
      existing,
      day,
    );
    for (const r of add) {
      await saveSession({
        date: r.date,
        activity: r.activity,
        whoop_activity: r.activityName,
        duration_min: r.durationMin,
        intensity: 'moderate',
        kcal_override: null,
        actual_kcal: r.kcal,
        actual_duration_min: r.durationMin,
        start_time: r.startedAt.slice(11, 16),
        notes: `From ${health.name}`,
      });
    }
    result.added = add.length;
    const keep = [...processed, ...fresh.map((r) => r.healthId)].slice(-400);
    await AsyncStorage.setItem(PROCESSED, JSON.stringify(keep)).catch(() => {});
  }

  // ── weight ──
  const weighIns = await listWeighIns(localDate(from)).catch(() => []);
  const toAdd = weighInsToAdd(await health.weights(from, now), new Set(weighIns.map((w) => w.date)));
  for (const w of toAdd) await saveWeighIn(w.date, w.kg);
  if (toAdd.length) {
    // Keep the profile weight (which drives targets) on the smoothed trend, as the weigh-in screen does.
    const all = await listWeighIns(addDays(day, -90));
    const latest = weightTrend(all).at(-1);
    if (latest) await updateProfile(profile.id, { weight_kg: Math.round(latest.trend * 10) / 10 });
  }
  result.weighIns = toAdd.length;
  await syncWeightsToHealth();

  // ── steps ──
  await syncSteps();

  await AsyncStorage.setItem(LAST_SYNC, now.toISOString()).catch(() => {});
  return result;
}

let writingWeights: Promise<void> | null = null;

/**
 * Writes weigh-ins logged in aCcountable or Ledger to Health, replacing one whose weight changed
 * and removing one that was deleted. Quiet when Health isn't linked or can't take weights.
 */
export function syncWeightsToHealth(): Promise<void> {
  return (writingWeights ??= writeWeights()
    .catch(() => {})
    .finally(() => {
      writingWeights = null;
    }));
}

async function writeWeights() {
  if (!health.canWriteWeight || !(await healthEnabled())) return;
  // Linked before weigh-ins were written: the system sheet lists just the new permission, once.
  if ((await AsyncStorage.getItem(WEIGHT_ASKED).catch(() => null)) !== '1') {
    await AsyncStorage.setItem(WEIGHT_ASKED, '1').catch(() => {});
    await health.connect().catch(() => false);
  }
  const now = new Date();
  const since = addDays(today(), -WEIGHT_DAYS);
  const [y, m, d] = since.split('-').map(Number);
  const [weighIns, inHealth, stored] = await Promise.all([
    listWeighIns(since),
    health.weights(new Date(y, m - 1, d), now),
    AsyncStorage.getItem(WEIGHTS_WRITTEN).catch(() => null),
  ]);
  const plan = weightsToWrite(
    officialOnly(weighIns).map((w) => ({ date: w.date, kg: w.weight_kg })),
    stored ? (JSON.parse(stored) as Record<string, WrittenWeight>) : {},
    inHealth,
    since,
  );
  const known = plan.known;
  const save = () => AsyncStorage.setItem(WEIGHTS_WRITTEN, JSON.stringify(known)).catch(() => {});
  for (const r of plan.remove) await health.deleteWeight(r.id).catch(() => {});
  try {
    for (const w of plan.write) {
      // Today's as it's logged; earlier days' (from Ledger, or filled in late) in the morning.
      const at = w.date === today() ? now : new Date(`${w.date}T08:00:00`);
      const id = await health.writeWeight(w.date, w.kg, at);
      known[w.date] = id ? { kg: w.kg, id } : { kg: w.kg };
    }
  } finally {
    // Access not given stops the writes; what was written so far is remembered.
    await save();
  }
}

/** Writes a day's food to Health (replacing what was written for it before). Quiet if it's off. */
export async function writeFoodToHealth(day: HealthDay): Promise<void> {
  if (!(await healthEnabled())) return;
  await health.writeDay(day).catch(() => {});
}
