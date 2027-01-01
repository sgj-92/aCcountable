// Supabase Edge Function: the in-app AI training coach. It chats with the person about their
// goals, builds a training plan for a set number of weeks (sessions with exercises, day by day),
// and adjusts it when they miss a day or do something else. A new plan is a draft the person
// reviews and refines in the chat; it only starts when they start it ({ action: "start" }).
// Changes to the running plan are suggestions saved on the reply (coach_chat.proposal) until the
// person applies them ({ action: "apply", id }) or says no ({ action: "decline", id }).
// Plans live in training_plans / plan_sessions; conversations in coach_threads (several, each one
// archivable or deletable) with their messages in coach_chat. A message gets a "thinking" reply
// straight away, finished in the background within Supabase's time limit (the app watches it);
// one that fails says why and can be tried again ({ action: "retry", id }). Everything runs as
// the signed-in person (RLS).
//
// Secrets: ANTHROPIC_API_KEY (required), DAILY_SCAN_LIMIT (optional, shared with the other AI
// features, default 60 AI calls per user per day).

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import {
  addDays,
  CreatePlanSchema,
  describeOp,
  expandPlan,
  issues,
  isoWeekday,
  logSets,
  mondayOf,
  niceDay,
  ProposalSchema,
  startShiftDays,
  SuggestWorkoutSchema,
  threadTitle,
  TOOLS,
  UpdateSessionsSchema,
  type CreatePlanInput,
  type LogSet,
  type Proposal,
  type SuggestedWorkout,
  type SessionOp,
  type UpdateSessionsInput,
} from './plan.ts';

const MODEL = 'claude-opus-5-5';
const MAX_TOOL_ROUNDS = 4;
const HISTORY = 30;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const RequestSchema = z.union([
  // A message, in a conversation (none: a new one, named after the message).
  z.object({ message: z.string().trim().min(1).max(4000), today: ISO, threadId: z.string().uuid().optional() }),
  // Start the draft (it becomes the plan), or throw it away; the coach's note goes in the conversation.
  z.object({ action: z.enum(['start', 'discard']), today: ISO, threadId: z.string().uuid().optional() }),
  // Apply, or turn down, the changes suggested on one of the coach's replies; or try a failed reply again.
  z.object({ action: z.enum(['apply', 'decline', 'retry']), id: z.string().uuid(), today: ISO }),
]);
const CHAT_COLUMNS = 'id,thread_id,role,content,changes,proposal,workout,status,created_at';

// Supabase stops a function after 150 s (400 s on paid plans), counting work done after the
// response. Replies are finished within this, so they're never cut off half-way.
const BUDGET_MS = 135_000;
// No new round (after using a tool) once this much has gone.
const LAST_ROUND_MS = 70_000;

const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayLabel = (iso: string) => `${DAY[isoWeekday(iso)]} ${iso}`;

const SYSTEM_PROMPT = `You are the training coach inside aCcountable, a calorie and training app. You help the person plan and stick to training that fits their goals and what they enjoy, over a set period (usually 8, 10 or 12 weeks), and you adjust the plan with them as life happens.

How you work:
- Talk like a good personal coach: warm, direct, practical, British English, short paragraphs. No lectures, no hype.
- Planning is a conversation, like talking it over with a coach in a chat. Don't rush to a plan. Find out their goal(s), how many days a week they can train and which days suit, how long sessions can be, what they enjoy and want to include (e.g. padel), their current level, any injuries, and the equipment they have (gym, home, courts). Ask for what's missing a few questions at a time, not one by one. Talk through options and trade-offs, suggest ideas, answer their questions, and push back kindly when something won't serve their goal.
- Build plans as phases (e.g. Base → Build → Peak) with a weekly template each, progressing load sensibly. Fit sessions on the days they gave. Include rest and recovery. Give strength sessions real exercises with sets, reps and effort (RPE), conditioning sessions clear intervals, and padel sessions a skill focus with drills (or "match play" with a focus). Keep session titles short.
- For fat loss alongside sport: combine strength (to keep muscle), conditioning and their sport; nutrition is handled elsewhere in the app, so only mention food briefly when it matters (e.g. fuelling a long match).
- When you know enough (or they ask to see something), describe the shape in a few lines and save it with create_plan. That saves a DRAFT: the app shows it to them week by week, but nothing goes on their calendar and their current plan (if any) keeps running until they tap Start on the draft. Then keep refining it with them: create_plan again to rework it, update_sessions (draft session ids) for small tweaks. When it looks right, tell them they can tap Start. Never say the plan has started or is on their calendar; only they can start it. If they ask you to go ahead and start it, explain they just tap Start on the draft.
- If they have a draft already (see the context), you're refining that one.
- When they miss a session, do something else, feel tired or sore, or their week changes: acknowledge it without guilt, then suggest how to adjust the coming days with update_sessions (move, swap, shorten or drop sessions; mark missed ones skipped and replaced ones swapped). Don't cram missed work in; protect recovery and the key sessions.
- If they can't do today's session as planned, offer a realistic option for today (shorter, easier, at home, or swap it with another day this week) and show how the rest of the week shifts. If what they can do is unclear (time, place, energy), ask one quick question first.
- Changes to their CURRENT plan are suggestions until they confirm: the app shows them under your reply with Apply and Not quite buttons. So say in a line or two what you'd change and why, then ask if that works. Never say you've changed the plan when you've only suggested it. If they agree to your latest suggestion in their message, call apply_proposed_changes. If they want something different, suggest again with update_sessions; it replaces the earlier suggestion. Changes to a DRAFT apply straight away.
- Logged training (from the app, Apple Health / Health Connect or WHOOP) is listed in the context. Use it to see what they actually did.
- They also keep a training log in the app for sessions they do on their own, set by set (weights, reps, times). It's in the context: use it to pitch weights and progress exercises (e.g. "you did 24 kg × 8 last week, try 26 kg"), and to spot when something has stalled.
- When they want a one-off session to do on their own (today's workout, a hotel-gym or home session, something to replace a session they can't do), write it out in your reply in a few lines and call suggest_workout. The app shows it under your reply with an "Add to my training log" button; once added it's ready to start, pre-filled with your sets and their last weights. It isn't in their log until they tap it, so don't say you've added it. If they agree to a workout you described without the tool, call suggest_workout then. Plan changes still go through update_sessions.
- After changing the draft or applying changes, say briefly what changed. Never invent session ids; use the ids in the context.
- Dates: today is given in the context. Weeks run Monday to Sunday.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

interface PlanRow {
  id: string;
  name: string;
  goal: string;
  summary: string;
  start_date: string;
  weeks: number;
  phases: { name: string; weeks: number; focus?: string }[];
}
interface PlanSessionRow {
  id: string;
  date: string;
  position: number;
  activity: string;
  title: string;
  duration_min: number;
  intensity: string;
  focus: string;
  exercises: { name: string; detail?: string }[];
  status: string;
  note: string | null;
}

interface LogWorkoutRow {
  date: string;
  title: string;
  status: 'planned' | 'active' | 'done';
  source: string;
  planned_min: number | null;
  started_at: string | null;
  ended_at: string | null;
  notes: string | null;
  workout_exercises: { position: number; name: string; kind: string; target: string | null; sets: LogSet[] }[];
}

/** The training log, for the coach: what they did set by set, and what's waiting. */
function logText(rows: LogWorkoutRow[]): string[] {
  const done = rows.filter((w) => w.status === 'done').slice(0, 10);
  const waiting = rows.filter((w) => w.status !== 'done');
  if (!done.length && !waiting.length) return [];
  const out = ['', 'Their training log (workouts logged set by set, newest first):'];
  const exercises = (w: LogWorkoutRow) =>
    [...(w.workout_exercises ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((e) => `    ${e.name}: ${w.status === 'done' ? logSets(e.kind, e.sets ?? []) : e.target || `${(e.sets ?? []).length} sets`}`);
  for (const w of done) {
    const mins = w.started_at && w.ended_at ? Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60_000) : null;
    out.push(`- ${dayLabel(w.date)}: ${w.title}${mins && mins > 0 && mins < 600 ? `, ${mins} min` : ''}${w.notes ? ` (${w.notes.slice(0, 80)})` : ''}`, ...exercises(w));
  }
  if (!done.length) out.push('- nothing logged set by set yet');
  for (const w of waiting) {
    out.push(`- ${w.status === 'active' ? 'Under way now' : `Added, not started (${dayLabel(w.date)})`}: ${w.title}${w.source === 'coach' ? ' (your suggestion)' : ''}`, ...exercises(w));
  }
  return out;
}

/** What the coach knows right now: the person, their plan, what they've logged. */
async function loadContext(db: SupabaseClient, today: string) {
  const from = addDays(today, -28);
  const [profile, plan, draftPlan, logged, weighIns, waiting, workouts] = await Promise.all([
    db.from('profiles').select('display_name,sex,birth_date,height_cm,weight_kg,goal,goal_rate_kg_per_week,lifestyle').maybeSingle(),
    db.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'active').maybeSingle(),
    db.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'draft').maybeSingle(),
    db
      .from('training_sessions')
      .select('date,activity,duration_min,intensity,whoop_activity,notes,actual_duration_min,missed')
      .gte('date', from)
      .lte('date', today)
      .order('date'),
    db.from('weigh_ins').select('date,weight_kg').eq('official', true).gte('date', addDays(today, -90)).order('date'),
    db.from('coach_chat').select('id,proposal').eq('proposal->>status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    // Their training log: workouts they've logged set by set, and ones waiting to be done.
    db
      .from('workouts')
      .select('date,title,status,source,planned_min,started_at,ended_at,notes,workout_exercises(position,name,kind,target,sets)')
      .gte('date', addDays(today, -60))
      .order('date', { ascending: false })
      .limit(16),
  ]);
  const p = plan.data as PlanRow | null;
  const d = draftPlan.data as PlanRow | null;
  const sessionsOf = async (id: string) =>
    (((await db.from('plan_sessions').select('id,date,position,activity,title,duration_min,intensity,focus,exercises,status,note').eq('plan_id', id).order('date').order('position')).data ??
      []) as PlanSessionRow[]);
  const [sessions, draftSessions] = await Promise.all([p ? sessionsOf(p.id) : [], d ? sessionsOf(d.id) : []]);
  return {
    profile: profile.data as Record<string, unknown> | null,
    plan: p,
    sessions,
    draft: d,
    draftSessions,
    logged: logged.data ?? [],
    weighIns: weighIns.data ?? [],
    pending: (waiting.data?.proposal as Proposal | undefined) ?? null,
    // Missing before the training log's migration runs; the coach works without it.
    workouts: ((workouts.error ? [] : workouts.data) ?? []) as LogWorkoutRow[],
  };
}

function contextText(ctx: Awaited<ReturnType<typeof loadContext>>, today: string): string {
  const lines: string[] = [`Today is ${dayLabel(today)}.`];
  const pr = ctx.profile;
  if (pr) {
    const age = pr.birth_date ? Math.floor((Date.parse(today) - Date.parse(String(pr.birth_date))) / 31_557_600_000) : null;
    lines.push(
      `About them: ${[pr.sex, age ? `${age} years` : null, pr.height_cm ? `${pr.height_cm} cm` : null, pr.weight_kg ? `${pr.weight_kg} kg` : null, pr.lifestyle ? `${pr.lifestyle} lifestyle` : null]
        .filter(Boolean)
        .join(', ')}. Weight goal in the app: ${pr.goal ?? 'not set'}${pr.goal === 'lose' && pr.goal_rate_kg_per_week ? ` (${pr.goal_rate_kg_per_week} kg/week)` : ''}.`,
    );
  }
  const w = ctx.weighIns as { date: string; weight_kg: number }[];
  if (w.length) {
    const first = w[0];
    const last = w[w.length - 1];
    lines.push(`Weigh-ins (last 90 days): ${first.weight_kg} kg on ${first.date} → ${last.weight_kg} kg on ${last.date} (${w.length} check-ins).`);
  }
  const logged = ctx.logged as { date: string; activity: string; duration_min: number; actual_duration_min: number | null; intensity: string; whoop_activity: string | null; notes: string | null; missed?: boolean }[];
  lines.push('', 'Training logged in the last 4 weeks:');
  if (logged.length) {
    for (const s of logged) {
      if (s.missed) lines.push(`- ${dayLabel(s.date)}: ${s.whoop_activity ?? s.activity} was planned but DIDN'T HAPPEN`);
      else lines.push(`- ${dayLabel(s.date)}: ${s.whoop_activity ?? s.activity}, ${s.actual_duration_min ?? s.duration_min} min, ${s.intensity}${s.notes ? ` (${s.notes.slice(0, 80)})` : ''}`);
    }
  } else lines.push('- nothing logged');
  lines.push(...logText(ctx.workouts));

  if (ctx.draft) lines.push('', ...draftText(ctx.draft, ctx.draftSessions));
  if (!ctx.plan) {
    lines.push('', 'They have no current training plan.');
    return lines.join('\n');
  }
  const p = ctx.plan;
  const end = addDays(mondayOf(p.start_date), p.weeks * 7 - 1);
  const week = Math.floor((Date.parse(mondayOf(today)) - Date.parse(mondayOf(p.start_date))) / (7 * 86_400_000)) + 1;
  lines.push(
    '',
    `Current plan: "${p.name}", ${p.weeks} weeks, ${dayLabel(p.start_date)} to ${dayLabel(end)}${week >= 1 && week <= p.weeks ? ` (now in week ${week})` : today < p.start_date ? ' (not started yet)' : ' (finished)'}.`,
    `Goal: ${p.goal || '-'}`,
    `Phases: ${p.phases.map((ph) => `${ph.name} (${ph.weeks} wk${ph.focus ? `: ${ph.focus}` : ''})`).join(' → ') || '-'}`,
  );
  const past = ctx.sessions.filter((s) => s.date < today);
  const missed = past.filter((s) => s.status === 'planned');
  lines.push(
    `So far: ${past.filter((s) => s.status === 'done').length} done, ${past.filter((s) => s.status === 'skipped').length} skipped, ${past.filter((s) => s.status === 'swapped').length} swapped, ${missed.length} past sessions not marked.`,
  );
  const window = ctx.sessions.filter((s) => s.date >= addDays(today, -14) && s.date <= addDays(today, 28));
  lines.push('', 'Sessions from 2 weeks ago to 4 weeks ahead (id | day | activity | title | minutes | intensity | status):');
  for (const s of window) {
    lines.push(`- ${s.id} | ${dayLabel(s.date)} | ${s.activity} | ${s.title} | ${s.duration_min} | ${s.intensity} | ${s.status}${s.note ? ` | note: ${s.note}` : ''}`);
    if (s.date >= today && s.date <= addDays(today, 7) && s.exercises.length) {
      lines.push(`    exercises: ${s.exercises.map((e) => `${e.name}${e.detail ? ` (${e.detail})` : ''}`).join('; ')}`);
    }
  }
  const later = ctx.sessions.filter((s) => s.date > addDays(today, 28)).length;
  if (later) lines.push(`(${later} more sessions after that.)`);
  if (ctx.pending?.status === 'pending' && ctx.pending.changes.length) {
    lines.push('', 'Your last suggestion for the current plan, waiting for them to confirm (Apply in the app, or apply_proposed_changes if they agree in chat):');
    for (const ch of ctx.pending.changes) lines.push(`- ${ch.text}`);
  }
  return lines.join('\n');
}

/** The draft for the coach: its shape, and the first two weeks of each phase with ids. */
function draftText(d: PlanRow, sessions: PlanSessionRow[]): string[] {
  const monday = mondayOf(d.start_date);
  const lines = [
    `DRAFT plan (not started; they start it by tapping Start): "${d.name}", ${d.weeks} weeks from ${dayLabel(d.start_date)}.`,
    `Goal: ${d.goal || '-'}`,
    `Summary: ${d.summary || '-'}`,
    `Phases: ${d.phases.map((ph) => `${ph.name} (${ph.weeks} wk${ph.focus ? `: ${ph.focus}` : ''})`).join(' → ') || '-'}`,
    `Draft sessions (${sessions.length} in all). The first two weeks of each phase (id | day | activity | title | minutes | intensity | exercises):`,
  ];
  let week = 0;
  for (const ph of d.phases) {
    const from = addDays(monday, week * 7);
    const to = addDays(monday, (week + Math.min(2, ph.weeks)) * 7 - 1);
    lines.push(`  ${ph.name}:`);
    for (const s of sessions.filter((x) => x.date >= from && x.date <= to)) {
      lines.push(
        `  - ${s.id} | ${dayLabel(s.date)} | ${s.activity} | ${s.title} | ${s.duration_min} | ${s.intensity} | ${s.exercises.map((e) => `${e.name}${e.detail ? ` (${e.detail})` : ''}`).join('; ') || '-'}`,
      );
    }
    week += ph.weeks;
  }
  lines.push('For changes across many weeks, rework the draft with create_plan rather than editing sessions one by one.');
  return lines;
}

interface Change {
  kind: 'plan' | 'draft' | 'add' | 'update' | 'remove';
  text: string;
}

async function createPlan(db: SupabaseClient, input: CreatePlanInput, today: string, threadId: string): Promise<{ result: string; changes: Change[] }> {
  if (input.start_date < addDays(today, -7)) return { result: 'start_date is too far in the past; start today or later.', changes: [] };
  const { sessions, weeks, endDate } = expandPlan(input);
  if (sessions.length === 0) return { result: 'That plan has no sessions. Add sessions to the phases.', changes: [] };
  // A new draft replaces the old one (its sessions go with it); the current plan is untouched.
  const gone = await db.from('training_plans').delete().eq('status', 'draft');
  if (gone.error) throw new Error(gone.error.message);
  const plan = await db
    .from('training_plans')
    .insert({
      status: 'draft',
      // The chat it was drafted in, so the app can open that conversation from the plan.
      thread_id: threadId,
      name: input.name,
      goal: input.goal,
      summary: input.summary,
      start_date: input.start_date,
      weeks,
      phases: input.phases.map((p) => ({ name: p.name, weeks: p.weeks, focus: p.focus })),
    })
    .select('id')
    .single();
  if (plan.error) throw new Error(plan.error.message);
  const rows = sessions.map((s) => ({ ...s, plan_id: plan.data.id }));
  for (let i = 0; i < rows.length; i += 400) {
    const res = await db.from('plan_sessions').insert(rows.slice(i, i + 400));
    if (res.error) throw new Error(res.error.message);
  }
  return {
    result: `Saved the draft "${input.name}": ${weeks} weeks, ${sessions.length} sessions, ${dayLabel(input.start_date)} to ${dayLabel(endDate)}. It is not started: they can look through it in the app and tap Start when happy.`,
    changes: [{ kind: 'draft', text: `Draft plan: ${input.name} · ${weeks} weeks from ${niceDay(input.start_date)}` }],
  };
}

interface Existing {
  id: string;
  date: string;
  title: string;
  duration_min: number;
  plan_id: string;
}

/** The current plan, the draft, and their sessions by id. */
async function sessionIndex(db: SupabaseClient) {
  const plans = (((await db.from('training_plans').select('id,status').in('status', ['active', 'draft'])).data ?? []) as { id: string; status: string }[]);
  const current = plans.find((p) => p.status === 'active') ?? null;
  const draft = plans.find((p) => p.status === 'draft') ?? null;
  const rows = plans.length
    ? (((await db.from('plan_sessions').select('id,date,title,duration_min,plan_id').in('plan_id', plans.map((p) => p.id))).data ?? []) as Existing[])
    : [];
  return { current, draft, existing: new Map(rows.map((s) => [s.id, s])) };
}
type Index = Awaited<ReturnType<typeof sessionIndex>>;

/** Makes the changes (already checked against the index). */
async function applyOps(db: SupabaseClient, ops: { op: SessionOp; planId: string }[], idx: Index) {
  const changes: Change[] = [];
  const problems: string[] = [];
  for (const { op, planId } of ops) {
    const s = op.op === 'add' ? undefined : idx.existing.get(op.id);
    const label = op.op === 'add' ? op.title : (s?.title ?? op.id);
    let res;
    if (op.op === 'add') {
      const { op: _op, plan: _plan, ...fields } = op;
      res = await db.from('plan_sessions').insert({ ...fields, plan_id: planId, position: 9 });
    } else if (op.op === 'remove') res = await db.from('plan_sessions').delete().eq('id', op.id);
    else {
      const { op: _op, id: _id, ...patch } = op;
      res = await db.from('plan_sessions').update(patch).eq('id', op.id);
    }
    if (res.error) problems.push(`${op.op} ${label}: ${res.error.message}`);
    else changes.push({ kind: op.op, text: `${describeOp(op, s, false)}${planId === idx.draft?.id ? ' (draft)' : ''}` });
  }
  return { changes, problems };
}

/**
 * Changes to the draft happen now; changes to the current plan go in `suggested` (saved on the
 * reply for the person to apply).
 */
async function updateSessions(db: SupabaseClient, input: UpdateSessionsInput, suggested: Proposal): Promise<{ result: string; changes: Change[] }> {
  const idx = await sessionIndex(db);
  if (!idx.current && !idx.draft) return { result: 'There is no plan or draft to change. Use create_plan first.', changes: [] };
  const now: { op: SessionOp; planId: string }[] = [];
  const later: { op: SessionOp; text: string }[] = [];
  const problems: string[] = [];
  for (const op of input.changes) {
    let planId: string | undefined;
    if (op.op === 'add') {
      const target = op.plan === 'draft' ? idx.draft : op.plan === 'current' ? idx.current : (idx.current ?? idx.draft);
      if (!target) {
        problems.push(`add ${op.title}: there is no ${op.plan === 'draft' ? 'draft' : 'current plan'}`);
        continue;
      }
      planId = target.id;
    } else {
      planId = idx.existing.get(op.id)?.plan_id;
      if (!planId) {
        problems.push(`${op.op} ${op.id}: no session with that id in the current plan or the draft`);
        continue;
      }
    }
    if (planId === idx.draft?.id) now.push({ op, planId });
    else later.push({ op, text: describeOp(op, op.op === 'add' ? undefined : idx.existing.get(op.id), true) });
  }
  const done = await applyOps(db, now, idx);
  problems.push(...done.problems);
  if (later.length) {
    // One suggestion per reply: a second call this turn replaces the first.
    suggested.ops = later.map((l) => l.op);
    suggested.changes = later.map((l) => ({ kind: 'suggest', text: l.text }));
  }
  const parts: string[] = [];
  if (now.length) parts.push(`${done.changes.length} change${done.changes.length === 1 ? '' : 's'} made to the draft.`);
  if (later.length) {
    parts.push(
      `Suggested ${later.length} change${later.length === 1 ? '' : 's'} to their current plan, NOT applied yet (the app shows them with Apply / Not quite): ${later.map((l) => l.text).join('; ')}. Ask them if that works.`,
    );
  }
  if (problems.length) parts.push(`Problems: ${problems.join('; ')}`);
  return { result: parts.join(' ') || 'Nothing changed.', changes: done.changes };
}

/** Applies a saved suggestion to the current plan (its sessions must still be in it). */
async function applyProposal(db: SupabaseClient, rowId: string, proposal: Proposal) {
  const idx = await sessionIndex(db);
  if (!idx.current) return { changes: [] as Change[], problems: ['there is no current plan any more'] };
  const ops: { op: SessionOp; planId: string }[] = [];
  const problems: string[] = [];
  for (const op of proposal.ops) {
    if (op.op !== 'add' && idx.existing.get(op.id)?.plan_id !== idx.current.id) {
      problems.push(`${op.op === 'remove' ? 'remove' : 'change'} a session that's no longer in your plan`);
      continue;
    }
    ops.push({ op, planId: idx.current.id });
  }
  const done = await applyOps(db, ops, idx);
  const saved = await db.from('coach_chat').update({ proposal: { ...proposal, status: 'applied' } }).eq('id', rowId);
  if (saved.error) done.problems.push(saved.error.message);
  return { changes: done.changes, problems: [...problems, ...done.problems] };
}

/** The latest suggestion still waiting for an answer. */
async function pendingProposal(db: SupabaseClient) {
  const r = await db.from('coach_chat').select('id,proposal').eq('proposal->>status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle();
  const parsed = ProposalSchema.safeParse(r.data?.proposal);
  return r.data && parsed.success ? { id: r.data.id as string, proposal: parsed.data } : null;
}

/** Older suggestions nobody answered are replaced by a newer one. */
async function replacePending(db: SupabaseClient) {
  const rows = ((await db.from('coach_chat').select('id,proposal').eq('proposal->>status', 'pending')).data ?? []) as { id: string; proposal: Proposal }[];
  for (const r of rows) await db.from('coach_chat').update({ proposal: { ...r.proposal, status: 'replaced' } }).eq('id', r.id);
}

/**
 * The conversation to write in: the one given (it comes back from the archive when written in),
 * else your latest one, else a new one. Null if the one given was deleted.
 */
async function threadFor(db: SupabaseClient, userId: string, threadId: string | null | undefined, title?: string): Promise<string | null> {
  const now = new Date().toISOString();
  if (threadId) {
    const r = await db.from('coach_threads').update({ updated_at: now, archived_at: null }).eq('id', threadId).select('id').maybeSingle();
    return r.data ? threadId : null;
  }
  if (!title) {
    const latest = await db.from('coach_threads').select('id').is('archived_at', null).order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (latest.data) {
      await db.from('coach_threads').update({ updated_at: now }).eq('id', latest.data.id);
      return latest.data.id as string;
    }
  }
  const made = await db.from('coach_threads').insert({ user_id: userId, title: title ?? 'Conversation' }).select('id').single();
  if (made.error) throw new Error(made.error.message);
  return made.data.id as string;
}

/** Saves a note from the coach into the conversation (so it knows what happened), for the app to show. */
async function note(db: SupabaseClient, userId: string, threadId: string | null, content: string, changes: Change[]) {
  const r = await db.from('coach_chat').insert({ user_id: userId, thread_id: threadId, role: 'assistant', content, changes }).select(CHAT_COLUMNS).single();
  return r.data ?? { role: 'assistant', thread_id: threadId, content, changes, status: 'done', created_at: new Date().toISOString() };
}

/** The person starts the draft: it becomes their plan (the old one is kept for history). */
async function startDraft(db: SupabaseClient, userId: string, threadId: string | null, today: string) {
  const found = await db.from('training_plans').select('id,name,start_date,weeks').eq('status', 'draft').maybeSingle();
  const d = found.data as { id: string; name: string; start_date: string; weeks: number } | null;
  if (!d) return json({ error: 'There’s no draft to start. Ask your coach for one.' }, 404);
  // Laid out for an earlier week: move it on to this week, each session keeping its weekday.
  const shift = startShiftDays(d.start_date, today);
  if (shift) {
    const rows = ((await db.from('plan_sessions').select('id,date').eq('plan_id', d.id)).data ?? []) as { id: string; date: string }[];
    for (let i = 0; i < rows.length; i += 20) {
      await Promise.all(rows.slice(i, i + 20).map((r) => db.from('plan_sessions').update({ date: addDays(r.date, shift) }).eq('id', r.id)));
    }
  }
  // It starts today at the earliest: days before that weren't part of it.
  const start = addDays(d.start_date, shift) < today ? today : addDays(d.start_date, shift);
  await db.from('plan_sessions').delete().eq('plan_id', d.id).lt('date', start);
  // The current plan is kept for history; its sessions from the new start that weren't done go.
  const old = await db.from('training_plans').select('id').eq('status', 'active').maybeSingle();
  if (old.data) {
    await db.from('plan_sessions').delete().eq('plan_id', old.data.id).eq('status', 'planned').gte('date', start);
    const archived = await db.from('training_plans').update({ status: 'archived' }).eq('id', old.data.id);
    if (archived.error) return json({ error: archived.error.message }, 500);
  }
  const started = await db.from('training_plans').update({ status: 'active', start_date: start }).eq('id', d.id);
  if (started.error) return json({ error: started.error.message }, 500);
  const reply = await note(
    db,
    userId,
    threadId,
    `You’ve started “${d.name}”. It’s on your Plan and Today from ${niceDay(start)}. Tell me whenever things change and we’ll adjust it.`,
    [{ kind: 'plan', text: `Started: ${d.name} · ${d.weeks} weeks from ${niceDay(start)}` }],
  );
  return json({ reply, started: true });
}

/** The person taps Apply (or Not quite) on a suggestion. */
async function answerProposal(db: SupabaseClient, userId: string, id: string, action: 'apply' | 'decline') {
  const row = await db.from('coach_chat').select('id,proposal,thread_id').eq('id', id).maybeSingle();
  const threadId = (row.data?.thread_id as string | null) ?? null;
  const parsed = ProposalSchema.safeParse(row.data?.proposal);
  if (!row.data || !parsed.success) return json({ error: 'That suggestion wasn’t found.' }, 404);
  const proposal = parsed.data;
  if (proposal.status !== 'pending') {
    return json(
      { error: proposal.status === 'applied' ? 'Those changes are already in your plan.' : 'That suggestion has been replaced. Ask your coach again.' },
      409,
    );
  }
  if (action === 'decline') {
    const saved = await db.from('coach_chat').update({ proposal: { ...proposal, status: 'declined' } }).eq('id', id);
    if (saved.error) return json({ error: saved.error.message }, 500);
    const reply = await note(db, userId, threadId, 'No problem, I’ve left your plan as it is. What would suit you better?', []);
    return json({ reply, proposal: { ...proposal, status: 'declined' } });
  }
  const done = await applyProposal(db, id, proposal);
  const text = done.changes.length
    ? `Done, your plan’s updated.${done.problems.length ? ` I couldn’t ${done.problems.join(', or ')}.` : ''}`
    : `I couldn’t make those changes (${done.problems.join('; ')}). Tell me what you’d like and I’ll suggest something fresh.`;
  // The suggestion's card already shows what changed; list it again only when some of it failed.
  const reply = await note(db, userId, threadId, text, done.problems.length ? done.changes : []);
  return json({ reply, proposal: { ...proposal, status: 'applied' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'Server is missing ANTHROPIC_API_KEY' }, 500);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await db.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  if (userError || !userData.user) return json({ error: 'Not signed in' }, 401);
  const userId = userData.user.id;

  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await req.json());
  } catch {
    return json({ error: 'Invalid request: expected { message, today }' }, 400);
  }
  if ('action' in body) {
    if (body.action === 'apply' || body.action === 'decline') return answerProposal(db, userId, body.id, body.action);
    if (body.action === 'retry') return retry(db, userId, apiKey, body.id, body.today);
    let threadId: string | null;
    try {
      threadId = await threadFor(db, userId, 'threadId' in body ? body.threadId : undefined);
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
    if (body.action === 'start') return startDraft(db, userId, threadId, body.today);
    const gone = await db.from('training_plans').delete().eq('status', 'draft').select('id');
    if (gone.error) return json({ error: gone.error.message }, 500);
    const reply = gone.data?.length ? await note(db, userId, threadId, 'Fair enough, I’ve thrown that draft away. Tell me what you’d like instead.', []) : null;
    return json({ reply });
  }

  const limited = await overLimit(db);
  if (limited) return json({ error: limited }, 429);

  let threadId: string | null;
  try {
    threadId = await threadFor(db, userId, body.threadId, body.threadId ? undefined : threadTitle(body.message));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
  if (!threadId) return json({ error: 'That chat was deleted. Start a new one.' }, 404);
  const saved = await db.from('coach_chat').insert({ user_id: userId, thread_id: threadId, role: 'user', content: body.message });
  if (saved.error) return json({ error: saved.error.message }, 500);
  return reply(db, userId, apiKey, threadId, body.today);
});

/** Over the shared daily AI limit: the message to show, else null. */
async function overLimit(db: SupabaseClient): Promise<string | null> {
  const limit = Number(Deno.env.get('DAILY_SCAN_LIMIT') ?? '60');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from('ai_scans').select('id', { count: 'exact', head: true }).gte('created_at', since);
  return (count ?? 0) >= limit ? `Daily AI limit reached (${limit}). Try again later.` : null;
}

/** A reply that failed, tried again: the failed one goes and the coach answers the conversation afresh. */
async function retry(db: SupabaseClient, userId: string, apiKey: string, id: string, today: string) {
  const row = await db.from('coach_chat').select('id,thread_id,status').eq('id', id).maybeSingle();
  if (!row.data || row.data.status !== 'failed' || !row.data.thread_id) return json({ error: 'There’s nothing to try again.' }, 404);
  const limited = await overLimit(db);
  if (limited) return json({ error: limited }, 429);
  await db.from('coach_chat').delete().eq('id', id);
  await threadFor(db, userId, row.data.thread_id as string);
  return reply(db, userId, apiKey, row.data.thread_id as string, today);
}

/**
 * Answers the conversation's latest message. The app gets a "thinking" reply straight away; the
 * coach finishes it in the background (the app watches it), so a long reply isn't cut off.
 */
async function reply(db: SupabaseClient, userId: string, apiKey: string, threadId: string, today: string) {
  const pending = await db
    .from('coach_chat')
    .insert({ user_id: userId, thread_id: threadId, role: 'assistant', content: '…', status: 'thinking' })
    .select(CHAT_COLUMNS)
    .single();
  if (pending.error) return json({ error: pending.error.message }, 500);
  const work = answer(db, userId, apiKey, threadId, pending.data.id as string, today);
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime) {
    runtime.waitUntil(work);
    return json({ threadId, reply: pending.data });
  }
  return json({ threadId, reply: await work });
}

/** Works out the coach's reply and saves it over the "thinking" one (as failed, saying why, if it can't). */
async function answer(db: SupabaseClient, userId: string, apiKey: string, threadId: string, rowId: string, today: string) {
  const started = Date.now();
  const finish = async (patch: Record<string, unknown>) => {
    const out = await db.from('coach_chat').update(patch).eq('id', rowId).select(CHAT_COLUMNS).single();
    if (out.error) console.error('Failed to save the reply:', out.error.message);
    return out.data ?? { id: rowId, thread_id: threadId, role: 'assistant', ...patch };
  };
  const fail = (content: string) => finish({ status: 'failed', content });

  const history = (((await db
    .from('coach_chat')
    .select('role,content')
    .eq('thread_id', threadId)
    .eq('status', 'done')
    .order('created_at', { ascending: false })
    .limit(HISTORY)).data ?? []) as { role: 'user' | 'assistant'; content: string }[]).reverse();

  // The conversation so far (alternating, starting with the person).
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of history) {
    const last = messages[messages.length - 1];
    if (!last && m.role === 'assistant') continue;
    if (last && last.role === m.role) last.content = `${last.content as string}\n\n${m.content}`;
    else messages.push({ role: m.role, content: m.content });
  }
  if (!messages.length || messages[messages.length - 1].role !== 'user') return fail('There’s no message to answer.');

  const client = new Anthropic({ apiKey });
  const replies: string[] = [];
  const changes: Change[] = [];
  const suggested: Proposal = { status: 'pending', ops: [], changes: [] };
  let workout: SuggestedWorkout | null = null;
  let stop: string | null = null;
  let outOfTime = false;
  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      // Fresh each round, so it shows what the tools just changed.
      const ctx = await loadContext(db, today);
      const response = await client.beta.messages.create(
        {
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          system: `${SYSTEM_PROMPT}\n\n--- Context ---\n${contextText(ctx, today)}`,
          tools: TOOLS as Anthropic.Beta.BetaToolUnion[],
          messages,
        },
        { timeout: Math.max(15_000, BUDGET_MS - (Date.now() - started)), maxRetries: 0 },
      );
      await db.from('ai_scans').insert({
        user_id: userId,
        model: response.model,
        kind: 'coach',
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
      });
      stop = response.stop_reason;
      for (const b of response.content) if (b.type === 'text' && b.text.trim()) replies.push(b.text.trim());
      if (response.stop_reason !== 'tool_use' || round === MAX_TOOL_ROUNDS) break;

      messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const b of response.content) {
        if (b.type !== 'tool_use') continue;
        let out: { result: string; changes: Change[] };
        try {
          if (b.name === 'create_plan') {
            const parsed = CreatePlanSchema.safeParse(b.input);
            out = parsed.success ? await createPlan(db, parsed.data, today, threadId) : { result: `Invalid input: ${issues(parsed.error)}`, changes: [] };
          } else if (b.name === 'update_sessions') {
            const parsed = UpdateSessionsSchema.safeParse(b.input);
            out = parsed.success ? await updateSessions(db, parsed.data, suggested) : { result: `Invalid input: ${issues(parsed.error)}`, changes: [] };
          } else if (b.name === 'suggest_workout') {
            const parsed = SuggestWorkoutSchema.safeParse(b.input);
            if (parsed.success) workout = parsed.data;
            out = {
              result: parsed.success
                ? `Shown under your reply with an "Add to my training log" button (${parsed.data.exercises.length} exercises). Nothing is in their log until they tap it.`
                : `Invalid input: ${issues(parsed.error)}`,
              changes: [],
            };
          } else if (b.name === 'apply_proposed_changes') {
            const waiting = await pendingProposal(db);
            if (!waiting) out = { result: 'There is no suggestion waiting to be applied.', changes: [] };
            else {
              const done = await applyProposal(db, waiting.id, waiting.proposal);
              out = { result: `Applied ${done.changes.length} change(s).${done.problems.length ? ` Problems: ${done.problems.join('; ')}` : ''}`, changes: done.changes };
            }
          } else out = { result: `Unknown tool ${b.name}`, changes: [] };
        } catch (e) {
          out = { result: `Failed: ${e instanceof Error ? e.message : String(e)}`, changes: [] };
        }
        changes.push(...out.changes);
        results.push({ type: 'tool_result', tool_use_id: b.id, content: out.result, is_error: out.changes.length === 0 && /^(Invalid|Failed|Unknown|There is no|Problems)/.test(out.result) });
      }
      messages.push({ role: 'user', content: results });
      // Running out of time: say what's done rather than start another round and be cut off.
      if (Date.now() - started > LAST_ROUND_MS) {
        outOfTime = true;
        break;
      }
    }
  } catch (err) {
    const tooLong = err instanceof Anthropic.APIConnectionTimeoutError;
    if (err instanceof Anthropic.RateLimitError) return fail('The AI service is busy. Try again in a moment.');
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('Anthropic auth failed — check ANTHROPIC_API_KEY');
      return fail('The AI service is misconfigured.');
    }
    if (!tooLong && err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status}:`, err.message);
    else if (!tooLong) console.error('Coach failed:', err);
    if (!changes.length && !suggested.ops.length && !workout) {
      return fail(
        tooLong
          ? 'That took me too long to work out. Try asking for a bit less at once, for example one phase or four weeks at a time.'
          : 'Something went wrong on my side. Try again.',
      );
    }
    // Some of it was done: say so.
    outOfTime = true;
  }

  let text = replies.join('\n\n');
  if (stop === 'refusal') text = text || 'Sorry, I can’t help with that one.';
  if (stop === 'max_tokens') text = `${text}\n\n(I ran out of room there. Ask me to carry on.)`.trim();
  if (outOfTime) text = `${text}\n\n(I ran out of time there. Ask me to carry on.)`.trim();
  const proposal = suggested.ops.length ? suggested : null;
  if (!text || text.startsWith('(')) {
    const lead = proposal
      ? 'Here’s what I’d change. Does that work?'
      : workout
        ? 'Here’s a workout for you. Add it to your training log when you’re ready.'
        : changes.length
          ? 'Done.'
          : 'Sorry, I didn’t catch that. Could you say it another way?';
    text = text ? `${lead}\n\n${text}` : lead;
  }
  if (proposal) await replacePending(db);
  return finish({ status: 'done', content: text.slice(0, 12000), changes, proposal, workout });
}
