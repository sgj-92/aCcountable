/**
 * Training plans from the AI coach, without the database: how sessions line up with what was
 * actually logged, how a plan splits into weeks, and what to call a session's state.
 */
import type { Activity, Intensity } from './nutrition';

export interface Exercise {
  name: string;
  detail?: string;
  notes?: string;
}

export type PlanSessionStatus = 'planned' | 'done' | 'skipped' | 'swapped';

export interface PlanSession {
  id: string;
  plan_id: string;
  date: string;
  position: number;
  activity: Activity;
  title: string;
  duration_min: number;
  intensity: Intensity;
  focus: string;
  exercises: Exercise[];
  done_exercises: number[];
  status: PlanSessionStatus;
  session_id: string | null;
  note: string | null;
}

export interface TrainingPlan {
  id: string;
  name: string;
  goal: string;
  summary: string;
  start_date: string;
  weeks: number;
  phases: { name: string; weeks: number; focus?: string }[];
  /** The coach chat it was drafted in (null for plans from before that was kept). */
  thread_id?: string | null;
}

/** Activities close enough that logging one does a session planned as the other. */
const FAMILY: Partial<Record<Activity, string>> = {
  padel: 'racket',
  tennis: 'racket',
  sport: 'racket',
  strength: 'gym',
  hiit: 'gym',
  run: 'cardio',
  cycle: 'cardio',
  row: 'cardio',
  swim: 'cardio',
};
export const sameKind = (a: Activity, b: Activity) => a === b || (!!FAMILY[a] && FAMILY[a] === FAMILY[b]);

/**
 * Planned sessions that logged training did (same day, same kind of thing), each logged session
 * used once. Only sessions still planned, up to today, and not already linked are matched.
 */
export function matchLogged(
  planned: Pick<PlanSession, 'id' | 'date' | 'activity' | 'status' | 'session_id'>[],
  logged: { id: string; date: string; activity: Activity }[],
  today: string,
): { planId: string; sessionId: string }[] {
  const used = new Set(planned.map((p) => p.session_id).filter(Boolean));
  const out: { planId: string; sessionId: string }[] = [];
  for (const p of planned) {
    if (p.status !== 'planned' || p.session_id || p.date > today) continue;
    const hit = logged.find((l) => l.date === p.date && !used.has(l.id) && sameKind(p.activity, l.activity));
    if (!hit) continue;
    used.add(hit.id);
    out.push({ planId: p.id, sessionId: hit.id });
  }
  return out;
}

const DAY_MS = 86_400_000;
const parse = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
export const addDaysISO = (iso: string, n: number) => new Date(parse(iso) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (iso: string) => {
  const d = new Date(parse(iso)).getUTCDay();
  return d === 0 ? 7 : d;
};
export const mondayOf = (iso: string) => addDaysISO(iso, 1 - weekday(iso));

/** Which week of the plan a date falls in (1-based; 0 before it starts, > weeks after). */
export function planWeek(plan: Pick<TrainingPlan, 'start_date'>, date: string): number {
  return Math.floor((parse(mondayOf(date)) - parse(mondayOf(plan.start_date))) / (7 * DAY_MS)) + 1;
}

export const planEnd = (plan: Pick<TrainingPlan, 'start_date' | 'weeks'>) => addDaysISO(mondayOf(plan.start_date), plan.weeks * 7 - 1);

/** The phase a week is in. */
export function phaseFor(plan: Pick<TrainingPlan, 'phases'>, week: number): { name: string; focus?: string } | null {
  let end = 0;
  for (const p of plan.phases) {
    end += p.weeks;
    if (week <= end) return p;
  }
  return null;
}

/** A week of the plan, Monday to Sunday, with each day's sessions in order. */
export function weekDays(plan: Pick<TrainingPlan, 'start_date'>, sessions: PlanSession[], week: number) {
  const monday = addDaysISO(mondayOf(plan.start_date), (week - 1) * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysISO(monday, i);
    return { date, sessions: sessions.filter((s) => s.date === date).sort((a, b) => a.position - b.position) };
  });
}

/** How a session stands: planned sessions in the past count as missed. */
export function sessionState(s: Pick<PlanSession, 'status' | 'date'>, today: string): PlanSessionStatus | 'missed' | 'today' {
  if (s.status !== 'planned') return s.status;
  if (s.date < today) return 'missed';
  return s.date === today ? 'today' : 'planned';
}

export const STATE_LABEL: Record<ReturnType<typeof sessionState>, string> = {
  planned: 'Planned',
  today: 'Today',
  done: 'Done',
  skipped: 'Skipped',
  swapped: 'Did something else',
  missed: 'Not logged',
};

/** Done / due so far, for the plan's progress. */
export function planProgress(sessions: Pick<PlanSession, 'status' | 'date'>[], today: string) {
  const due = sessions.filter((s) => s.date <= today);
  return {
    done: due.filter((s) => s.status === 'done' || s.status === 'swapped').length,
    due: due.length,
    total: sessions.length,
  };
}

/** Coach replies are light Markdown: split into paragraphs, bullets and **bold** runs. */
export function coachBlocks(text: string): { bullet: boolean; parts: { text: string; bold: boolean }[] }[] {
  return text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '')
    .map((line) => {
      const m = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
      const body = (m ? m[1] : line).replace(/^#+\s*/, '');
      const parts = body
        .split(/(\*\*[^*]+\*\*)/)
        .filter(Boolean)
        .map((p) => (p.startsWith('**') && p.endsWith('**') ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }));
      return { bullet: !!m, parts };
    });
}

/** Whether a coach reply's changes were to the draft plan (so its card should open the draft). */
export function touchesDraft(changes: { kind: string; text: string }[] | null | undefined): boolean {
  return (changes ?? []).some((ch) => ch.kind === 'draft' || ch.text.endsWith(' (draft)'));
}

export type DayMark = 'rest' | 'done' | 'missed' | 'planned' | 'skipped';

/**
 * The Monday-to-Sunday week around `date`, each day marked by how its sessions stand: done
 * (all done or swapped), missed (one still open in the past), planned (still to do), skipped
 * (all skipped), or rest (nothing planned).
 */
export function weekStrip(sessions: Pick<PlanSession, 'date' | 'status'>[], date: string, today: string): { date: string; mark: DayMark; count: number }[] {
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDaysISO(monday, i);
    const own = sessions.filter((s) => s.date === d);
    let mark: DayMark = 'rest';
    if (own.some((s) => s.status === 'planned')) mark = d < today ? 'missed' : 'planned';
    else if (own.length && own.every((s) => s.status === 'skipped')) mark = 'skipped';
    else if (own.length) mark = 'done';
    return { date: d, mark, count: own.length };
  });
}
