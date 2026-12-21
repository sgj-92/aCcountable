// The coach's plan logic, kept apart from the request handling so it can be tested:
// the tools Claude can call, their input schemas, and turning a phased plan into dated sessions.

import { z } from 'zod';

export const ACTIVITIES = ['run', 'cycle', 'swim', 'strength', 'hiit', 'row', 'sport', 'padel', 'tennis', 'walk', 'yoga', 'other'] as const;
export const INTENSITIES = ['easy', 'moderate', 'hard'] as const;
export const STATUSES = ['planned', 'done', 'skipped', 'swapped'] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const text = (max: number) => z.string().trim().max(max);

export const ExerciseSchema = z.object({
  name: text(80).min(1),
  detail: text(120).default(''),
  notes: text(200).optional(),
});

const SessionFields = {
  activity: z.enum(ACTIVITIES),
  title: text(80).min(1),
  duration_min: z.number().int().min(5).max(600),
  intensity: z.enum(INTENSITIES),
  focus: text(300).default(''),
  exercises: z.array(ExerciseSchema).max(20).default([]),
};

export const TemplateSessionSchema = z.object({ weekday: z.number().int().min(1).max(7), ...SessionFields });

export const CreatePlanSchema = z.object({
  name: text(80).min(1),
  goal: text(500).default(''),
  summary: text(2000).default(''),
  start_date: isoDate,
  phases: z
    .array(
      z.object({
        name: text(60).min(1),
        weeks: z.number().int().min(1).max(16),
        focus: text(300).default(''),
        sessions: z.array(TemplateSessionSchema).max(14),
      }),
    )
    .min(1)
    .max(6),
});
export type CreatePlanInput = z.infer<typeof CreatePlanSchema>;

export const UpdateSessionsSchema = z.object({
  changes: z
    .array(
      z.discriminatedUnion('op', [
        z.object({ op: z.literal('add'), date: isoDate, plan: z.enum(['current', 'draft']).optional(), ...SessionFields }),
        z.object({
          op: z.literal('update'),
          id: z.string().uuid(),
          date: isoDate.optional(),
          activity: SessionFields.activity.optional(),
          title: SessionFields.title.optional(),
          duration_min: SessionFields.duration_min.optional(),
          intensity: SessionFields.intensity.optional(),
          focus: text(300).optional(),
          exercises: z.array(ExerciseSchema).max(20).optional(),
          status: z.enum(STATUSES).optional(),
          note: text(500).optional(),
        }),
        z.object({ op: z.literal('remove'), id: z.string().uuid() }),
      ]),
    )
    .min(1)
    .max(60),
});
export type UpdateSessionsInput = z.infer<typeof UpdateSessionsSchema>;
export type SessionOp = UpdateSessionsInput['changes'][number];

/** A one-off workout the coach suggests; the app shows it with a button to add it to the training log. */
export const SuggestWorkoutSchema = z.object({
  date: isoDate,
  ...SessionFields,
  exercises: z.array(ExerciseSchema).min(1).max(20),
});
export type SuggestedWorkout = z.infer<typeof SuggestWorkoutSchema>;

/** A change the coach suggested to the current plan, waiting for the person to Apply it. */
export const ProposalSchema = z.object({
  status: z.enum(['pending', 'applied', 'declined', 'replaced']),
  ops: UpdateSessionsSchema.shape.changes.element.array().max(120),
  changes: z.array(z.object({ kind: z.string(), text: z.string() })),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** The tools as Claude sees them (JSON Schema). */
export const TOOLS = [
  {
    name: 'create_plan',
    description:
      'Save a DRAFT training plan for the person to look over. Lay it out as phases; each phase has a weekly template of sessions by weekday that repeats for that phase\'s weeks. The app turns it into dated sessions from start_date. It replaces any earlier draft; their current plan (if they have one) is untouched. Nothing goes on their calendar until they tap Start on the draft in the app, so draft once you know enough and rework it (call again) as the conversation goes.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short plan name, e.g. "12 weeks: lean and sharper at padel".' },
        goal: { type: 'string', description: 'The goal in the person\'s words.' },
        summary: { type: 'string', description: 'A few sentences on how the plan works and progresses.' },
        start_date: { type: 'string', description: 'YYYY-MM-DD. Usually the coming Monday, or today if they want to start now.' },
        phases: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'e.g. "Base", "Build", "Peak".' },
              weeks: { type: 'integer', description: 'How many weeks this phase lasts.' },
              focus: { type: 'string' },
              sessions: { type: 'array', items: sessionJson({ weekday: true }) },
            },
            required: ['name', 'weeks', 'sessions'],
          },
        },
      },
      required: ['name', 'start_date', 'phases'],
    },
  },
  {
    name: 'update_sessions',
    description:
      'Change sessions in the current plan or the draft: add sessions, update one (move its date, change what it is, set its status to done/skipped/swapped, add a note), or remove one. Use the session ids from the context. For add, say which plan with plan ("current" or "draft"; by default the current plan, or the draft when there\'s no current plan). Don\'t change sessions already done unless asked. Changes to the draft apply straight away. Changes to the CURRENT plan are only a suggestion: the app shows them under your reply with Apply and Not quite buttons, and nothing changes until they apply them. Put everything you suggest for this reply in one call; a new suggestion replaces any earlier one still waiting.',
    input_schema: {
      type: 'object',
      properties: {
        changes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['add', 'update', 'remove'] },
              id: { type: 'string', description: 'Session id (update, remove).' },
              date: { type: 'string', description: 'YYYY-MM-DD (add; or update to move it).' },
              plan: { type: 'string', enum: ['current', 'draft'], description: 'add: which plan it goes in.' },
              ...sessionJson({ weekday: false }).properties,
              status: { type: 'string', enum: [...STATUSES] },
              note: { type: 'string' },
            },
            required: ['op'],
          },
        },
      },
      required: ['changes'],
    },
  },
  {
    name: 'suggest_workout',
    description:
      'Suggest one workout for them to do on their own, outside the plan: e.g. "give me a session for today", a hotel-gym or home workout, or a replacement when they can\'t do the planned one. The app shows it under your reply with an "Add to my training log" button; once added it\'s ready to start, with each exercise\'s sets filled in from your prescription and the weights they used last time. Nothing is added until they tap it. One per reply (a later call replaces it). Use common exercise names (they can look each one up for a demo video), and prescriptions like "3 × 8–10 @ RPE 7", "4 × 40 s", "10 min easy" so the app can read sets and reps. For changes to their plan, use update_sessions instead.',
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD, usually today.' }, ...sessionJson({ weekday: false }).properties },
      required: ['date', 'activity', 'title', 'duration_min', 'intensity', 'exercises'],
    },
  },
  {
    name: 'apply_proposed_changes',
    description:
      'Apply the changes you suggested earlier to their current plan (listed in the context as waiting for them to confirm). Only call this when their latest message clearly agrees to that suggestion (e.g. "yes", "do it", "sounds good").',
    input_schema: { type: 'object', properties: {} },
  },
];

function sessionJson({ weekday }: { weekday: boolean }) {
  return {
    type: 'object',
    properties: {
      ...(weekday ? { weekday: { type: 'integer', description: '1 = Monday … 7 = Sunday.' } } : {}),
      activity: { type: 'string', enum: [...ACTIVITIES] },
      title: { type: 'string', description: 'e.g. "Lower-body strength", "Padel: net play drills".' },
      duration_min: { type: 'integer' },
      intensity: { type: 'string', enum: [...INTENSITIES] },
      focus: { type: 'string', description: 'One line on the point of the session.' },
      exercises: {
        type: 'array',
        description: 'Exercises or drills in order. detail is the prescription, e.g. "3 × 8–10 @ RPE 7", "10 min easy", "4 × 30 s on / 30 s off".',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, detail: { type: 'string' }, notes: { type: 'string' } },
          required: ['name', 'detail'],
        },
      },
    },
    required: weekday ? ['weekday', 'activity', 'title', 'duration_min', 'intensity'] : [],
  };
}

// ───────────── dates ─────────────

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 1 = Monday … 7 = Sunday. */
export function isoWeekday(iso: string): number {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export const mondayOf = (iso: string) => addDays(iso, 1 - isoWeekday(iso));

export interface SessionRow {
  date: string;
  position: number;
  activity: (typeof ACTIVITIES)[number];
  title: string;
  duration_min: number;
  intensity: (typeof INTENSITIES)[number];
  focus: string;
  exercises: z.infer<typeof ExerciseSchema>[];
}

/**
 * The plan's dated sessions: each phase's weekly template repeated for its weeks, from the
 * week of start_date (days before start_date in that first week are left out).
 */
export function expandPlan(plan: CreatePlanInput): { sessions: SessionRow[]; weeks: number; endDate: string } {
  const monday = mondayOf(plan.start_date);
  const sessions: SessionRow[] = [];
  let week = 0;
  for (const phase of plan.phases) {
    for (let w = 0; w < phase.weeks && week < 16; w++, week++) {
      const perDay = new Map<string, number>();
      const ordered = [...phase.sessions].sort((a, b) => a.weekday - b.weekday);
      for (const s of ordered) {
        const date = addDays(monday, week * 7 + s.weekday - 1);
        if (date < plan.start_date) continue;
        const position = perDay.get(date) ?? 0;
        perDay.set(date, position + 1);
        const { weekday: _w, ...fields } = s;
        sessions.push({ date, position, ...fields });
      }
    }
  }
  return { sessions, weeks: week, endDate: addDays(monday, week * 7 - 1) };
}

/**
 * Starting a draft that was laid out to begin in an earlier week: how many days to move it on so
 * its first week is this week (whole weeks, so each session keeps its weekday). 0 if it's not late.
 */
export function startShiftDays(startDate: string, today: string): number {
  const late = (Date.parse(mondayOf(today)) - Date.parse(mondayOf(startDate))) / 86_400_000;
  return late > 0 ? late : 0;
}

/** Error text for a tool's input that failed validation, for Claude to correct. */
export function issues(err: z.ZodError): string {
  return err.issues
    .slice(0, 8)
    .map((i) => `${i.path.join('.') || 'input'}: ${i.message}`)
    .join('; ');
}

/** A date as people read it: "Tue 15 Dec". */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const niceDay = (iso: string) => `${WEEKDAYS[isoWeekday(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/**
 * One change in words, as a suggestion ("Move Padel to Thu 17 Dec") or done ("Moved …").
 * `s` is the session it changes (for update and remove).
 */
export function describeOp(op: SessionOp, s: { title: string; date: string; duration_min?: number } | undefined, proposed: boolean): string {
  const v = (suggest: string, done: string) => (proposed ? suggest : done);
  if (op.op === 'add') return `${v('Add', 'Added')} ${op.title} on ${niceDay(op.date)} (${op.duration_min} min)`;
  const title = s?.title ?? 'a session';
  const day = s ? niceDay(s.date) : '';
  if (op.op === 'remove') return `${v('Drop', 'Removed')} ${title} (${day})`;
  if (op.status && op.status !== 'planned') return `${v('Mark', 'Marked')} ${title} (${day}) as ${op.status}`;
  const renamed = op.title && op.title !== title ? op.title : null;
  const minutes = op.duration_min && op.duration_min !== s?.duration_min ? `${op.duration_min} min` : null;
  const what = [renamed, minutes].filter(Boolean).join(', ');
  if (op.date && op.date !== s?.date) return `${v('Move', 'Moved')} ${title} to ${niceDay(op.date)}${what ? `, now ${what}` : ''}`;
  if (what) return `${v('Change', 'Changed')} ${title} (${day}) to ${what}`;
  return `${v('Adjust', 'Adjusted')} ${title} (${day})`;
}

/** A short title from someone's first message: its first 60 characters, cut at a word. */
export function threadTitle(message: string): string {
  const t = message.replace(/\s+/g, ' ').trim();
  if (t.length <= 60) return t || 'New chat';
  const cut = t.slice(0, 60);
  // Cut mid-word: back to the last whole word.
  const whole = /[\s,.;:!?-]/.test(t[60]) ? cut : cut.slice(0, Math.max(cut.lastIndexOf(' '), 30));
  return `${whole.replace(/[\s,.;:!?-]+$/, '')}…`;
}

// ───────────── training log ─────────────

export interface LogSet {
  kg?: number | null;
  reps?: number | null;
  sec?: number | null;
  km?: number | null;
  rpe?: number | null;
  warmup?: boolean;
  done?: boolean;
}

/** An exercise's working sets, short, for the coach: "24kg×8, 24kg×8, 26kg×6 @RPE9", "3×45s". */
export function logSets(kind: string, sets: LogSet[]): string {
  const w = sets.filter((s) => s.done && !s.warmup);
  if (!w.length) return 'no sets done';
  const one = (s: LogSet) => {
    const rpe = s.rpe != null ? ` @RPE${s.rpe}` : '';
    if (kind === 'time') return `${s.sec ?? '?'}s${rpe}`;
    if (kind === 'distance') return `${s.km ?? '?'}km${s.sec ? ` in ${Math.round(s.sec / 60)}min` : ''}${rpe}`;
    if (kind === 'reps') return `${s.reps ?? '?'} reps${s.kg ? ` +${s.kg}kg` : ''}${rpe}`;
    return `${s.kg != null ? `${s.kg}kg×` : ''}${s.reps ?? '?'}${rpe}`;
  };
  const all = w.map(one);
  return all.length > 1 && all.every((x) => x === all[0]) ? `${all.length} × ${all[0]}` : all.join(', ');
}
