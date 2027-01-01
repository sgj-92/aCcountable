/**
 * The Journey tab, without the database: turns weigh-ins, training, ratings and plans into the
 * stops along the road. Past days with something on them, today, and the days ahead that a
 * training plan or program has something planned for, with signposts where a phase starts,
 * a month turns and a weight milestone is passed.
 */

export type Mood = 'on' | 'mostly' | 'off';
export type Verdict = 'great' | 'good' | 'mixed' | 'off';
export type Intensity = 'easy' | 'moderate' | 'hard';

export const FOOD_LABEL: Record<Mood, string> = { on: 'On plan', mostly: 'Mostly', off: 'Off plan' };
export const EFFORT_LABEL: Record<Mood, string> = { on: 'Full effort', mostly: 'Some effort', off: 'Low effort' };
export const VERDICT_LABEL: Record<Verdict, string> = { great: 'Great day', good: 'On track', mixed: 'Mixed day', off: 'Off track' };
export type Met = 'yes' | 'partly' | 'no';
export const MET_LABEL: Record<Met, string> = { yes: 'expectations met', partly: 'expectations partly met', no: 'expectations not met' };

/** "Jay: Great day · expectations met", the coach's line on a day. */
export function reviewLine(r: Pick<JourneyReview, 'coach' | 'verdict' | 'met'>): string {
  const parts = [r.verdict ? VERDICT_LABEL[r.verdict] : null, r.met ? MET_LABEL[r.met] : null].filter(Boolean) as string[];
  const text = parts.length ? parts.join(' · ') : 'commented';
  return `${r.coach ? r.coach.split(' ')[0] : 'Coach'}: ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export interface JourneyTraining {
  label: string;
  minutes: number;
  intensity: Intensity;
  /** Planned, then marked as didn't happen. */
  missed?: boolean;
}

export interface JourneyPlanned extends JourneyTraining {
  id: string;
  status: 'planned' | 'done' | 'skipped' | 'swapped';
}

export interface JourneyReview {
  /** Null for a comment without a verdict. */
  verdict: Verdict | null;
  coach: string | null;
  comment: string | null;
  /** Who wrote it, so you can reply. */
  coachId?: string;
  /** Whether the day's expectations were met, in the coach's view. */
  met?: Met | null;
}

/** A message between you and your coach about a day (replies to their comment, and theirs back). */
export interface JourneyMessage {
  /** Sent by whoever is looking at the road. */
  mine: boolean;
  /** The other person's name, for messages that aren't mine. */
  who: string;
  text: string;
  /** The coach in the conversation. */
  coachId: string;
}

export interface JourneyPhase {
  name: string;
  focus?: string;
  /** Week of the plan (1-based). */
  week: number;
}

export interface JourneyDay {
  date: string;
  weight: number | null;
  /** Change since the weigh-in before it (readings that count only). */
  weightChange: number | null;
  /** The day's weigh-in was habit only: shown, but not counted for tracking. */
  weightHabit?: true;
  training: JourneyTraining[];
  planned: JourneyPlanned[];
  dayTypes: string[];
  food: Mood | null;
  effort: Mood | null;
  reviews: JourneyReview[];
  /** Messages about this day, oldest first. */
  messages: JourneyMessage[];
  /** The coach's checklist that day (past days and today), if there is one. */
  checklist: { done: number; total: number; extra: number } | null;
  eaten: number | null;
  target: number | null;
  closed: boolean;
  phase: JourneyPhase | null;
  when: 'past' | 'today' | 'future';
}

export type JourneyItem =
  | { kind: 'day'; key: string; day: JourneyDay }
  | { kind: 'start'; key: string; date: string; weight: number | null }
  | { kind: 'phase'; key: string; date: string; name: string; focus?: string; weeks: number; number: number }
  | { kind: 'finish'; key: string; date: string; name: string }
  | { kind: 'month'; key: string; date: string; label: string }
  | { kind: 'milestone'; key: string; date: string; kg: number; direction: 'down' | 'up' };

export interface JourneyInput {
  today: string;
  /** `official: false`: a habit-only weigh-in (shown on its day, left out of changes and milestones). */
  weighIns: { date: string; weight: number; official?: boolean }[];
  training: (JourneyTraining & { date: string })[];
  checkins: { date: string; food: Mood | null; effort: Mood | null }[];
  reviews: (JourneyReview & { date: string })[];
  messages?: (JourneyMessage & { date: string })[];
  /** Checklist progress by date (see checklistByDay). */
  checklist?: Record<string, { done: number; total: number; extra: number }>;
  eaten: Record<string, number>;
  targets: Record<string, number>;
  closed: string[];
  /** Day type names by date (assigned, or what the program says for days not yet assigned). */
  dayTypes: Record<string, string[]>;
  plan: {
    name: string;
    start_date: string;
    weeks: number;
    phases: { name: string; weeks: number; focus?: string }[];
    sessions: (JourneyPlanned & { date: string })[];
  } | null;
  /** How far ahead to show days that only a program plans (a training plan shows to its end). */
  aheadDays?: number;
}

const DAY_MS = 86_400_000;
const parse = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const addDaysISO = (iso: string, n: number) => new Date(parse(iso) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (iso: string) => ((new Date(parse(iso)).getUTCDay() + 6) % 7) + 1;
const mondayOf = (iso: string) => addDaysISO(iso, 1 - weekday(iso));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Every 2 kg away from where you started is a milestone. */
export const MILESTONE_KG = 2;

export function planWeekOf(start: string, date: string): number {
  return Math.floor((parse(mondayOf(date)) - parse(mondayOf(start))) / (7 * DAY_MS)) + 1;
}

export function phaseAt(phases: { name: string; weeks: number; focus?: string }[], week: number) {
  let end = 0;
  for (const [i, p] of phases.entries()) {
    const startWeek = end + 1;
    end += p.weeks;
    if (week >= startWeek && week <= end) return { ...p, number: i + 1, startWeek };
  }
  return null;
}

const group = <T extends { date: string }>(rows: T[]) => {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(r.date, [...(m.get(r.date) ?? []), r]);
  return m;
};

/** Whether there's anything to show for a past day. */
export const hasContent = (d: JourneyDay) =>
  d.weight != null ||
  d.training.length > 0 ||
  d.planned.length > 0 ||
  d.food != null ||
  d.effort != null ||
  d.reviews.length > 0 ||
  d.messages.length > 0 ||
  !!(d.checklist && (d.checklist.done || d.checklist.extra)) ||
  (d.eaten ?? 0) > 0 ||
  d.closed;

/** How the day went, for the colour of its stop: the coach's view first, then your own. */
/**
 * A day's colour: the coach's latest verdict if there is one; otherwise your own ratings, green
 * when everything was on plan, red only when everything was off, and amber for anything between.
 */
export function dayTone(d: Pick<JourneyDay, 'reviews' | 'food' | 'effort'>): 'good' | 'mixed' | 'off' | null {
  const v = [...d.reviews].reverse().find((r) => r.verdict)?.verdict;
  if (v) return v === 'great' || v === 'good' ? 'good' : v === 'mixed' ? 'mixed' : 'off';
  const own = [d.food, d.effort].filter((x): x is Mood => x != null);
  if (!own.length) return null;
  if (own.every((x) => x === 'on')) return 'good';
  if (own.every((x) => x === 'off')) return 'off';
  return 'mixed';
}

export function buildJourney(input: JourneyInput): JourneyItem[] {
  const { today } = input;
  const weighIns = [...input.weighIns].sort((a, b) => a.date.localeCompare(b.date));
  const training = group(input.training);
  const planned = group(input.plan?.sessions ?? []);
  const reviews = group(input.reviews);
  const messages = group(input.messages ?? []);
  const checkins = new Map(input.checkins.map((c) => [c.date, c]));
  const closed = new Set(input.closed);
  const weightOn = new Map<string, { weight: number; change: number | null; habit: boolean }>();
  let lastCounted: number | null = null;
  for (const w of weighIns) {
    const habit = w.official === false;
    weightOn.set(w.date, { weight: w.weight, change: !habit && lastCounted != null ? +(w.weight - lastCounted).toFixed(1) : null, habit });
    if (!habit) lastCounted = w.weight;
  }

  const plan = input.plan;
  const planEnd = plan ? addDaysISO(mondayOf(plan.start_date), plan.weeks * 7 - 1) : null;

  // From the first thing recorded to the last thing planned (or today).
  const dates = [
    ...weighIns.map((w) => w.date),
    ...input.training.map((t) => t.date),
    ...input.checkins.map((c) => c.date),
    ...input.reviews.map((r) => r.date),
    ...(input.messages ?? []).map((m) => m.date),
    ...Object.keys(input.eaten).filter((d) => input.eaten[d] > 0),
    ...input.closed,
  ].filter((d) => d <= today);
  const first = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : today;
  const aheadLimit = addDaysISO(today, input.aheadDays ?? 28);
  const futureDates = [
    ...(plan?.sessions.map((s) => s.date) ?? []),
    ...Object.keys(input.dayTypes).filter((d) => input.dayTypes[d].length),
  ].filter((d) => d > today && (d <= aheadLimit || (planEnd != null && d <= planEnd)));
  const last = [today, ...futureDates, ...(planEnd && planEnd > today ? [planEnd] : [])].reduce((a, b) => (a > b ? a : b));

  const items: JourneyItem[] = [];
  const startWeight = weighIns.find((w) => w.date >= first && w.official !== false)?.weight ?? null;
  items.push({ kind: 'start', key: `start-${first}`, date: first, weight: startWeight });
  let milestone = 0;
  let lastMonth = first.slice(0, 7);

  for (let date = first; date <= last; date = addDaysISO(date, 1)) {
    const when = date < today ? 'past' : date === today ? 'today' : 'future';
    const month = date.slice(0, 7);
    if (month !== lastMonth) {
      lastMonth = month;
      items.push({ kind: 'month', key: `month-${month}`, date, label: `${MONTHS[+month.slice(5) - 1]} ${month.slice(0, 4)}` });
    }

    let phase: JourneyPhase | null = null;
    if (plan && date >= mondayOf(plan.start_date) && planEnd && date <= planEnd) {
      const week = planWeekOf(plan.start_date, date);
      const p = phaseAt(plan.phases, week);
      if (p) {
        phase = { name: p.name, focus: p.focus, week };
        // A signpost on the first day of each phase (or the plan's first day).
        const phaseStart = addDaysISO(mondayOf(plan.start_date), (p.startWeek - 1) * 7);
        if (date === (phaseStart < plan.start_date ? plan.start_date : phaseStart)) {
          items.push({ kind: 'phase', key: `phase-${date}`, date, name: p.name, focus: p.focus, weeks: p.weeks, number: p.number });
        }
      }
    }

    const w = weightOn.get(date);
    const c = checkins.get(date);
    const day: JourneyDay = {
      date,
      weight: w?.weight ?? null,
      weightChange: w?.change ?? null,
      ...(w?.habit ? { weightHabit: true as const } : {}),
      training: (training.get(date) ?? []).map(({ label, minutes, intensity, missed }) => ({ label, minutes, intensity, ...(missed ? { missed: true } : {}) })),
      planned: (planned.get(date) ?? []).map(({ id, label, minutes, intensity, status }) => ({ id, label, minutes, intensity, status })),
      dayTypes: input.dayTypes[date] ?? [],
      food: c?.food ?? null,
      effort: c?.effort ?? null,
      reviews: (reviews.get(date) ?? []).map(({ verdict, coach, comment, coachId, met }) => ({
        verdict,
        coach,
        comment,
        ...(coachId ? { coachId } : {}),
        ...(met ? { met } : {}),
      })),
      messages: (messages.get(date) ?? []).map(({ mine, who, text, coachId }) => ({ mine, who, text, coachId })),
      checklist: date <= today ? (input.checklist?.[date] ?? null) : null,
      eaten: input.eaten[date] ?? null,
      target: input.targets[date] ?? null,
      closed: closed.has(date),
      phase,
      when,
    };
    const show =
      when === 'today' ||
      (when === 'past' ? hasContent(day) : (day.planned.length > 0 || day.dayTypes.length > 0) && (date <= aheadLimit || (planEnd != null && date <= planEnd)));
    if (show) items.push({ kind: 'day', key: date, day });

    // Weight milestones: each 2 kg further from the start, once.
    if (w && !w.habit && startWeight != null) {
      const away = Math.floor(Math.abs(w.weight - startWeight) / MILESTONE_KG) * MILESTONE_KG;
      if (away > milestone) {
        milestone = away;
        items.push({ kind: 'milestone', key: `milestone-${date}`, date, kg: away, direction: w.weight < startWeight ? 'down' : 'up' });
      }
    }

    if (plan && planEnd === date) items.push({ kind: 'finish', key: `finish-${date}`, date, name: plan.name });
  }
  return items;
}

/** Where today is in the list (to open there). */
export const todayIndex = (items: JourneyItem[]) => items.findIndex((i) => i.kind === 'day' && i.day.when === 'today');

/** A line for the top of the tab: where you started, where you are, how long you've been going. */
export function journeySummary(input: Pick<JourneyInput, 'weighIns' | 'today'>, items: JourneyItem[]) {
  const start = items.find((i) => i.kind === 'start');
  const sorted = [...input.weighIns].filter((w) => w.date <= input.today && w.official !== false).sort((a, b) => a.date.localeCompare(b.date));
  const days = start ? Math.round((parse(input.today) - parse(start.date)) / DAY_MS) + 1 : 1;
  const first = sorted[0]?.weight ?? null;
  const now = sorted[sorted.length - 1]?.weight ?? null;
  return { days, first, now, change: first != null && now != null ? +(now - first).toFixed(1) : null };
}

/** Training that happened on a day (not the sessions marked as didn't happen). */
export const doneTraining = (d: Pick<JourneyDay, 'training'>) => d.training.filter((t) => !t.missed);

/**
 * What was planned for a day but didn't happen: sessions marked so, the plan's skipped sessions,
 * and the plan's sessions left undone on a day that's past.
 */
export function missedOn(d: Pick<JourneyDay, 'training' | 'planned' | 'when'>): string[] {
  if (d.when === 'future') return [];
  return [
    ...d.training.filter((t) => t.missed).map((t) => t.label),
    ...d.planned.filter((p) => p.status === 'skipped' || (p.status === 'planned' && d.when === 'past')).map((p) => p.label),
  ];
}

/** The coach to reply to about a day: whoever last wrote to you about it, or last commented on it. */
export function replyTarget(day: JourneyDay): { id: string; name: string } | null {
  const msg = [...day.messages].reverse().find((m) => !m.mine);
  if (msg) return { id: msg.coachId, name: msg.who };
  const review = [...day.reviews].reverse().find((r) => r.coachId);
  return review?.coachId ? { id: review.coachId, name: review.coach ?? 'Your coach' } : null;
}
