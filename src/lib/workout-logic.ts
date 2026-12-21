/**
 * The training log without the database: reading a prescription like "3 × 8–10 @ RPE 7" into
 * sets, filling sets from what you did last time, records, and the numbers the screens show.
 */
import type { Activity, Intensity } from './nutrition';
import type { Exercise } from './training-plan-logic';

export type ExerciseKind = 'weight' | 'reps' | 'time' | 'distance';
export type WorkoutStatus = 'planned' | 'active' | 'done';
export type WorkoutSource = 'self' | 'plan' | 'coach' | 'repeat';

export interface WorkoutSet {
  kg?: number | null;
  reps?: number | null;
  sec?: number | null;
  km?: number | null;
  rpe?: number | null;
  warmup?: boolean;
  done: boolean;
}

export interface WorkoutExercise {
  id: string;
  workout_id: string;
  position: number;
  name: string;
  kind: ExerciseKind;
  target: string;
  notes: string | null;
  sets: WorkoutSet[];
  created_at?: string;
}

export interface Workout {
  id: string;
  date: string;
  title: string;
  activity: Activity;
  intensity: Intensity;
  status: WorkoutStatus;
  source: WorkoutSource;
  focus: string;
  plan: Exercise[];
  planned_min: number | null;
  notes: string | null;
  plan_session_id: string | null;
  coach_chat_id: string | null;
  session_id: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

/** A past time you did an exercise, for history and "last time". */
export interface ExerciseEntry {
  date: string;
  workoutId: string;
  title?: string;
  kind: ExerciseKind;
  sets: WorkoutSet[];
}

export const KIND_LABEL: Record<ExerciseKind, string> = {
  weight: 'Weight × reps',
  reps: 'Reps (bodyweight)',
  time: 'Time',
  distance: 'Distance',
};

export const MAX_SETS = 30;

/** Same key the database keeps (lowercase, single spaces), so history finds every spelling. */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

// ───────────── prescriptions ─────────────

export interface Prescription {
  sets: number;
  reps?: number;
  repsMax?: number;
  sec?: number;
  km?: number;
  kg?: number;
  rpe?: number;
}

const num = (s: string) => Number(s.replace(',', '.'));
const toSec = (n: number, unit: string) => (/^m/i.test(unit) ? Math.round(n * 60) : Math.round(n));

/**
 * Reads a coach's prescription: "3 × 8–10 @ RPE 7", "4 x 30 s on / 30 s off", "3 sets of 12",
 * "10 min easy", "5 km", "5 × 5 @ 60 kg". Null when there's nothing to go on.
 */
export function parsePrescription(detail: string | null | undefined): Prescription | null {
  if (!detail) return null;
  const d = detail.replace(/[×✕]/g, 'x').replace(/\s+/g, ' ').trim();
  const kg = d.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  const rpe = d.match(/\brpe\s*(\d+(?:[.,]\d+)?)/i);
  const extra = { ...(kg ? { kg: num(kg[1]) } : null), ...(rpe ? { rpe: num(rpe[1]) } : null) };

  const sets = d.match(/(\d+)\s*(?:x|sets? of|rounds? of)\s*(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+))?\s*(seconds|secs?|s|minutes|mins?|m|km)?\b/i);
  if (sets) {
    const n = clamp(Number(sets[1]), 1, 10);
    const a = num(sets[2]);
    const unit = sets[4] ?? '';
    if (/^km$/i.test(unit)) return { sets: n, km: a, ...extra };
    // "6 × 400 m": metres, not minutes.
    if (unit === 'm' && a >= 50) return { sets: n, km: a / 1000, ...extra };
    if (unit) return { sets: n, sec: toSec(a, unit), ...extra };
    return { sets: n, reps: Math.round(a), ...(sets[3] ? { repsMax: Number(sets[3]) } : null), ...extra };
  }
  const km = d.match(/(\d+(?:[.,]\d+)?)\s*km\b/i);
  if (km) return { sets: 1, km: num(km[1]), ...extra };
  const time = d.match(/(\d+(?:[.,]\d+)?)\s*(minutes|mins?|seconds|secs?|s)\b/i);
  if (time) return { sets: 1, sec: toSec(num(time[1]), time[2]), ...extra };
  return null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const BODYWEIGHT = /\b(push[- ]?ups?|press[- ]?ups?|pull[- ]?ups?|chin[- ]?ups?|dips?|burpees?|sit[- ]?ups?|crunch(es)?|mountain climbers?|jumping jacks?|box jumps?|air squats?|bodyweight|inverted rows?|leg raises?|hanging|bird dogs?|dead bugs?|glute bridges?|skater|star jumps?|tuck jumps?|v[- ]?ups?)\b/i;
const TIMED = /\b(plank|hold|wall sit|dead hang|stretch|skipping|jump rope|bike|cycle|cycling|row(ing)? machine|erg|treadmill|walk|jog|run|swim|cooldown|cool[- ]down|warm[- ]?up|mobility|foam roll)\b/i;

/** What to record for an exercise, from its name and prescription (and a known kind if any). */
export function guessKind(name: string, p: Prescription | null, known?: ExerciseKind): ExerciseKind {
  if (p?.km) return 'distance';
  if (p?.sec && !p.reps) return 'time';
  if (known) return known;
  if (p?.kg) return 'weight';
  if (BODYWEIGHT.test(name)) return 'reps';
  if (TIMED.test(name)) return 'time';
  return 'weight';
}

/** The sets you worked with last time (not warm-ups), for filling in today's. */
const working = (sets: WorkoutSet[]) => sets.filter((s) => s.done && !s.warmup);

/**
 * Today's sets for an exercise: as many as prescribed, with the prescribed reps/time, and the
 * weight you used last time (your heaviest working set) unless the coach gave one. With no
 * prescription, last time's sets; failing that, three empty ones (one for time/distance).
 */
export function plannedSets(kind: ExerciseKind, p: Prescription | null, last?: WorkoutSet[]): WorkoutSet[] {
  const prev = last ? working(last) : [];
  if (!p) {
    if (prev.length) return prev.slice(0, MAX_SETS).map(({ kg, reps, sec, km }) => clean({ kg, reps, sec, km, done: false }));
    return Array.from({ length: kind === 'weight' || kind === 'reps' ? 3 : 1 }, () => ({ done: false }));
  }
  const lastKg = prev.reduce<number | null>((m, s) => (s.kg != null && (m == null || s.kg > m) ? s.kg : m), null);
  const kg = kind === 'weight' ? (p.kg ?? lastKg) : null;
  return Array.from({ length: p.sets }, () =>
    clean({ kg, reps: kind === 'time' ? null : (p.reps ?? null), sec: p.sec ?? null, km: p.km ?? null, done: false }),
  );
}

/** Drops empty fields, so sets stay small in the database. */
export function clean(s: WorkoutSet): WorkoutSet {
  const out: WorkoutSet = { done: !!s.done };
  for (const k of ['kg', 'reps', 'sec', 'km', 'rpe'] as const) {
    const v = s[k];
    if (v != null && Number.isFinite(v)) out[k] = v;
  }
  if (s.warmup) out.warmup = true;
  return out;
}

export interface NewExercise {
  name: string;
  kind: ExerciseKind;
  target: string;
  notes: string | null;
  sets: WorkoutSet[];
}

/** A prescribed list (from the coach or your plan) as exercises ready to log. */
export function exercisesFromPlan(plan: Exercise[], last: Map<string, ExerciseEntry>, known: Map<string, ExerciseKind>): NewExercise[] {
  return plan
    .filter((e) => e.name?.trim())
    .slice(0, 30)
    .map((e) => {
      const name = e.name.trim().slice(0, 80);
      const p = parsePrescription(e.detail);
      const prev = last.get(nameKey(name));
      const kind = guessKind(name, p, prev?.kind ?? known.get(nameKey(name)));
      return { name, kind, target: (e.detail ?? '').slice(0, 120), notes: e.notes?.slice(0, 500) || null, sets: plannedSets(kind, p, prev?.sets) };
    });
}

/** An earlier workout again: same exercises and numbers, nothing ticked. */
export function exercisesToRepeat(exercises: Pick<WorkoutExercise, 'name' | 'kind' | 'target' | 'notes' | 'sets'>[]): NewExercise[] {
  return exercises.map((e) => {
    const sets = working(e.sets).map((s) => clean({ ...s, done: false, rpe: null }));
    return { name: e.name, kind: e.kind, target: e.target, notes: null, sets: sets.length ? sets : [{ done: false }] };
  });
}

/** One more set, like the one before it. */
export function nextSet(sets: WorkoutSet[]): WorkoutSet {
  const last = sets[sets.length - 1];
  return last ? clean({ ...last, done: false, warmup: false, rpe: null }) : { done: false };
}

// ───────────── numbers ─────────────

/** Estimated one-rep max (Epley). Null past 15 reps, where it stops meaning much. */
export function e1rm(kg: number | null | undefined, reps: number | null | undefined): number | null {
  if (!kg || !reps || reps < 1 || reps > 15) return null;
  return reps === 1 ? kg : Math.round(kg * (1 + reps / 30) * 10) / 10;
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
export const fmtKg = (kg: number) => `${fmtNum(kg)} kg`;

/** 45 → "45 s", 90 → "1:30", 600 → "10 min". */
export function fmtSec(sec: number): string {
  if (sec < 60) return `${sec} s`;
  if (sec % 60 === 0) return `${sec / 60} min`;
  return clock(sec);
}

/** Seconds as a clock: 75 → "1:15", 3725 → "1:02:05". */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** 52 → "52 min", 65 → "1 h 5 min". */
export function fmtMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** One set, as it reads: "40 kg × 8", "12 reps", "45 s", "5 km in 25:00". */
export function fmtSet(s: WorkoutSet, kind: ExerciseKind): string {
  switch (kind) {
    case 'weight':
      return s.kg != null && s.reps != null ? `${fmtNum(s.kg)} kg × ${s.reps}` : s.reps != null ? `${s.reps} reps` : s.kg != null ? fmtKg(s.kg) : '–';
    case 'reps':
      return s.reps != null ? `${s.reps} reps${s.kg ? ` +${fmtNum(s.kg)} kg` : ''}` : '–';
    case 'time':
      return s.sec != null ? fmtSec(s.sec) : '–';
    case 'distance':
      return s.km != null ? `${fmtNum(s.km)} km${s.sec ? ` in ${clock(s.sec)}` : ''}` : s.sec != null ? clock(s.sec) : '–';
  }
}

/** The working sets in short: "3 × 8 @ 40 kg" when they're all alike, else "40 × 8, 42.5 × 6". */
export function summarise(sets: WorkoutSet[], kind: ExerciseKind): string {
  const w = working(sets);
  if (!w.length) return 'No sets done';
  const all = w.map((s) => fmtSet(s, kind));
  if (all.every((x) => x === all[0])) {
    const s = w[0];
    if (kind === 'weight' && s.kg != null && s.reps != null) return `${w.length} × ${s.reps} @ ${fmtKg(s.kg)}`;
    return w.length > 1 ? `${w.length} × ${all[0]}` : all[0];
  }
  if (kind === 'weight') return w.map((s) => (s.kg != null && s.reps != null ? `${fmtNum(s.kg)} × ${s.reps}` : fmtSet(s, kind))).join(', ');
  return all.join(', ');
}

export interface Records {
  heaviest: number | null;
  bestE1rm: number | null;
  mostReps: number | null;
  longest: number | null;
  farthest: number | null;
}

const EMPTY: Records = { heaviest: null, bestE1rm: null, mostReps: null, longest: null, farthest: null };
const max = (a: number | null, b: number | null | undefined) => (b == null ? a : a == null ? b : Math.max(a, b));

export function records(entries: Pick<ExerciseEntry, 'sets'>[]): Records {
  let r = { ...EMPTY };
  for (const e of entries)
    for (const s of working(e.sets))
      r = {
        heaviest: max(r.heaviest, s.kg),
        bestE1rm: max(r.bestE1rm, e1rm(s.kg, s.reps)),
        mostReps: max(r.mostReps, s.reps),
        longest: max(r.longest, s.sec),
        farthest: max(r.farthest, s.km),
      };
  return r;
}

/** Which records a set beats (only once there's history to beat). */
export function setRecords(s: WorkoutSet, kind: ExerciseKind, before: Records, hasHistory: boolean): string[] {
  if (!hasHistory || !s.done || s.warmup) return [];
  const out: string[] = [];
  const beats = (v: number | null | undefined, best: number | null) => v != null && v > 0 && (best == null || v > best);
  if (kind === 'weight') {
    if (beats(s.kg, before.heaviest)) out.push('Heaviest');
    else if (beats(e1rm(s.kg, s.reps), before.bestE1rm)) out.push('Best 1RM');
  } else if (kind === 'reps') {
    if (beats(s.reps, before.mostReps)) out.push('Most reps');
  } else if (kind === 'time') {
    if (beats(s.sec, before.longest)) out.push('Longest');
  } else if (beats(s.km, before.farthest)) out.push('Farthest');
  return out;
}

/** The number a session is charted by: best est. 1RM (weight), most reps, longest, farthest. */
export function bestOf(sets: WorkoutSet[], kind: ExerciseKind): number | null {
  const r = records([{ sets }]);
  if (kind === 'weight') return r.bestE1rm ?? r.heaviest;
  if (kind === 'reps') return r.mostReps;
  if (kind === 'time') return r.longest;
  return r.farthest;
}

export interface WorkoutTotals {
  exercises: number;
  setsDone: number;
  setsTotal: number;
  volumeKg: number;
}

export function totals(exercises: Pick<WorkoutExercise, 'sets' | 'kind'>[]): WorkoutTotals {
  let setsDone = 0;
  let setsTotal = 0;
  let volumeKg = 0;
  for (const e of exercises)
    for (const s of e.sets) {
      if (!s.warmup) setsTotal++;
      if (!s.done || s.warmup) continue;
      setsDone++;
      if (s.kg && s.reps) volumeKg += s.kg * s.reps;
    }
  return { exercises: exercises.length, setsDone, setsTotal, volumeKg: Math.round(volumeKg) };
}

/** Minutes between start and end (at least 1), or null when it wasn't timed. */
export function elapsedMin(started: string | null, ended: string | null | Date): number | null {
  if (!started) return null;
  const end = ended instanceof Date ? ended.getTime() : ended ? Date.parse(ended) : Date.now();
  return Math.max(1, Math.round((end - Date.parse(started)) / 60000));
}

/** How hard it was from the RPEs you gave, else what it was planned as. */
export function intensityFrom(exercises: Pick<WorkoutExercise, 'sets'>[], planned: Intensity): Intensity {
  const rpes = exercises.flatMap((e) => working(e.sets).map((s) => s.rpe).filter((r): r is number => r != null));
  if (!rpes.length) return planned;
  const avg = rpes.reduce((a, b) => a + b, 0) / rpes.length;
  return avg >= 8.5 ? 'hard' : avg >= 6.5 ? 'moderate' : 'easy';
}

/** Exercises that have sets ticked, with only those sets (what finishing keeps). */
export function keepDone(exercises: WorkoutExercise[]): { keep: WorkoutExercise[]; drop: string[]; dropped: number } {
  const keep: WorkoutExercise[] = [];
  const drop: string[] = [];
  let dropped = 0;
  for (const e of exercises) {
    const sets = e.sets.filter((s) => s.done);
    dropped += e.sets.length - sets.length;
    if (sets.length) keep.push({ ...e, sets });
    else drop.push(e.id);
  }
  return { keep, drop, dropped };
}

// ───────────── history ─────────────

const DAY_MS = 86_400_000;
const dayNum = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
const mondayNum = (iso: string) => {
  const n = dayNum(iso);
  return n - ((n + 3) % 7); // 1970-01-01 was a Thursday
};

export interface LogStats {
  thisWeek: number;
  thisMonth: number;
  minutesThisWeek: number;
  /** Weeks in a row with at least one workout (this week counts once it has one). */
  streakWeeks: number;
}

export function logStats(done: { date: string; minutes: number | null }[], today: string): LogStats {
  const week = mondayNum(today);
  const month = today.slice(0, 7);
  const weeks = new Set(done.map((w) => mondayNum(w.date)));
  let streak = 0;
  for (let w = weeks.has(week) ? week : week - 7; weeks.has(w); w -= 7) streak++;
  const inWeek = done.filter((w) => mondayNum(w.date) === week && w.date <= today);
  return {
    thisWeek: inWeek.length,
    thisMonth: done.filter((w) => w.date.startsWith(month) && w.date <= today).length,
    minutesThisWeek: inWeek.reduce((a, w) => a + (w.minutes ?? 0), 0),
    streakWeeks: streak,
  };
}

/** Workouts in months, newest first: [{ month: '2026-12', items }]. */
export function byMonth<T extends { date: string }>(items: T[]): { month: string; items: T[] }[] {
  const out: { month: string; items: T[] }[] = [];
  for (const it of [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))) {
    const m = it.date.slice(0, 7);
    if (out[out.length - 1]?.month !== m) out.push({ month: m, items: [] });
    out[out.length - 1].items.push(it);
  }
  return out;
}

/** The latest entry per exercise, leaving out a given workout (the one you're doing). */
export function latestByName(rows: (ExerciseEntry & { name: string })[], exceptWorkout?: string): Map<string, ExerciseEntry> {
  const out = new Map<string, ExerciseEntry>();
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const r of sorted) {
    if (r.workoutId === exceptWorkout || !working(r.sets).length) continue;
    const k = nameKey(r.name);
    if (!out.has(k)) out.set(k, r);
  }
  return out;
}

/** Exercises matching a search, best first: starts-with, then word starts, then anywhere. */
export function searchNames<T extends { name: string }>(items: T[], query: string): T[] {
  const q = nameKey(query);
  if (!q) return items;
  const score = (n: string) => {
    const k = nameKey(n);
    if (k === q) return 0;
    if (k.startsWith(q)) return 1;
    if (k.split(/[\s-]+/).some((w) => w.startsWith(q))) return 2;
    if (k.includes(q)) return 3;
    const words = q.split(' ');
    return words.every((w) => k.includes(w)) ? 4 : 9;
  };
  return items
    .map((it) => ({ it, s: score(it.name) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.it.name.localeCompare(b.it.name))
    .map((x) => x.it);
}
