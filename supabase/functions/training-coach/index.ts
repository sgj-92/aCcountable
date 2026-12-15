// Supabase Edge Function: the in-app AI training coach. It chats with the person about their
// goals, builds a training plan for a set number of weeks (sessions with exercises, day by day),
// and adjusts it when they miss a day or do something else. A new plan is a draft the person
// reviews and refines in the chat; it only starts when they start it ({ action: "start" }).
// Changes to the running plan are suggestions saved on the reply (coach_chat.proposal) until the
// person applies them ({ action: "apply", id }) or says no ({ action: "decline", id }).
// Plans live in training_plans / plan_sessions; the conversation in coach_chat. Everything runs
// as the signed-in person (RLS).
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
  mondayOf,
  niceDay,
  ProposalSchema,
  startShiftDays,
  TOOLS,
  UpdateSessionsSchema,
  type CreatePlanInput,
  type Proposal,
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
  z.object({ message: z.string().trim().min(1).max(4000), today: ISO }),
  // Start the draft (it becomes the plan), or throw it away.
  z.object({ action: z.enum(['start', 'discard']), today: ISO }),
  // Apply, or turn down, the changes suggested on one of the coach's replies.
  z.object({ action: z.enum(['apply', 'decline']), id: z.string().uuid(), today: ISO }),
]);
const CHAT_COLUMNS = 'id,role,content,changes,proposal,created_at';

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

/** What the coach knows right now: the person, their plan, what they've logged. */
async function loadContext(db: SupabaseClient, today: string) {
  const from = addDays(today, -28);
  const [profile, plan, draftPlan, logged, weighIns, waiting] = await Promise.all([
    db.from('profiles').select('display_name,sex,birth_date,height_cm,weight_kg,goal,goal_rate_kg_per_week,lifestyle').maybeSingle(),
    db.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'active').maybeSingle(),
    db.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'draft').maybeSingle(),
    db
      .from('training_sessions')
      .select('date,activity,duration_min,intensity,whoop_activity,notes,actual_duration_min')
      .gte('date', from)
      .lte('date', today)
      .order('date'),
    db.from('weigh_ins').select('date,weight_kg').gte('date', addDays(today, -90)).order('date'),
    db.from('coach_chat').select('id,proposal').eq('proposal->>status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle(),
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
  const logged = ctx.logged as { date: string; activity: string; duration_min: number; actual_duration_min: number | null; intensity: string; whoop_activity: string | null; notes: string | null }[];
  lines.push('', 'Training logged in the last 4 weeks:');
  if (logged.length) {
    for (const s of logged) {
      lines.push(`- ${dayLabel(s.date)}: ${s.whoop_activity ?? s.activity}, ${s.actual_duration_min ?? s.duration_min} min, ${s.intensity}${s.notes ? ` (${s.notes.slice(0, 80)})` : ''}`);
    }
  } else lines.push('- nothing logged');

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

async function createPlan(db: SupabaseClient, input: CreatePlanInput, today: string): Promise<{ result: string; changes: Change[] }> {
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

/** Saves a note from the coach into the conversation (so it knows what happened), for the app to show. */
async function note(db: SupabaseClient, userId: string, content: string, changes: Change[]) {
  const r = await db.from('coach_chat').insert({ user_id: userId, role: 'assistant', content, changes }).select(CHAT_COLUMNS).single();
  return r.data ?? { role: 'assistant', content, changes, created_at: new Date().toISOString() };
}

/** The person starts the draft: it becomes their plan (the old one is kept for history). */
async function startDraft(db: SupabaseClient, userId: string, today: string) {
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
    `You’ve started “${d.name}”. It’s on your Plan and Today from ${niceDay(start)}. Tell me whenever things change and we’ll adjust it.`,
    [{ kind: 'plan', text: `Started: ${d.name} · ${d.weeks} weeks from ${niceDay(start)}` }],
  );
  return json({ reply, started: true });
}

/** The person taps Apply (or Not quite) on a suggestion. */
async function answerProposal(db: SupabaseClient, userId: string, id: string, action: 'apply' | 'decline') {
  const row = await db.from('coach_chat').select('id,proposal').eq('id', id).maybeSingle();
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
    const reply = await note(db, userId, 'No problem, I’ve left your plan as it is. What would suit you better?', []);
    return json({ reply, proposal: { ...proposal, status: 'declined' } });
  }
  const done = await applyProposal(db, id, proposal);
  const text = done.changes.length
    ? `Done, your plan’s updated.${done.problems.length ? ` I couldn’t ${done.problems.join(', or ')}.` : ''}`
    : `I couldn’t make those changes (${done.problems.join('; ')}). Tell me what you’d like and I’ll suggest something fresh.`;
  // The suggestion's card already shows what changed; list it again only when some of it failed.
  const reply = await note(db, userId, text, done.problems.length ? done.changes : []);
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
    if (body.action === 'start') return startDraft(db, userId, body.today);
    if (body.action === 'apply' || body.action === 'decline') return answerProposal(db, userId, body.id, body.action);
    const gone = await db.from('training_plans').delete().eq('status', 'draft').select('id');
    if (gone.error) return json({ error: gone.error.message }, 500);
    const reply = gone.data?.length ? await note(db, userId, 'Fair enough, I’ve thrown that draft away. Tell me what you’d like instead.', []) : null;
    return json({ reply });
  }

  const limit = Number(Deno.env.get('DAILY_SCAN_LIMIT') ?? '60');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from('ai_scans').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count ?? 0) >= limit) return json({ error: `Daily AI limit reached (${limit}). Try again later.` }, 429);

  const history = (((await db.from('coach_chat').select('role,content').order('created_at', { ascending: false }).limit(HISTORY)).data ?? []) as {
    role: 'user' | 'assistant';
    content: string;
  }[]).reverse();
  const saved = await db.from('coach_chat').insert({ user_id: userId, role: 'user', content: body.message });
  if (saved.error) return json({ error: saved.error.message }, 500);

  // The conversation so far (alternating, starting with the person), then this message.
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of [...history, { role: 'user' as const, content: body.message }]) {
    const last = messages[messages.length - 1];
    if (!last && m.role === 'assistant') continue;
    if (last && last.role === m.role) last.content = `${last.content as string}\n\n${m.content}`;
    else messages.push({ role: m.role, content: m.content });
  }

  const client = new Anthropic({ apiKey });
  const replies: string[] = [];
  const changes: Change[] = [];
  const suggested: Proposal = { status: 'pending', ops: [], changes: [] };
  let stop: string | null = null;
  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      // Fresh each round, so it shows what the tools just changed.
      const ctx = await loadContext(db, body.today);
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        system: `${SYSTEM_PROMPT}\n\n--- Context ---\n${contextText(ctx, body.today)}`,
        tools: TOOLS as Anthropic.Beta.BetaToolUnion[],
        messages,
      });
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
            out = parsed.success ? await createPlan(db, parsed.data, body.today) : { result: `Invalid input: ${issues(parsed.error)}`, changes: [] };
          } else if (b.name === 'update_sessions') {
            const parsed = UpdateSessionsSchema.safeParse(b.input);
            out = parsed.success ? await updateSessions(db, parsed.data, suggested) : { result: `Invalid input: ${issues(parsed.error)}`, changes: [] };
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
    }
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'The AI service is busy. Try again in a moment.' }, 503);
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('Anthropic auth failed — check ANTHROPIC_API_KEY');
      return json({ error: 'AI service is misconfigured' }, 500);
    }
    if (err instanceof Anthropic.APIError) {
      console.error(`Anthropic API error ${err.status}:`, err.message);
      return json({ error: 'AI service error. Try again.' }, 502);
    }
    console.error('Coach failed:', err);
    return json({ error: 'Something went wrong. Try again.' }, 502);
  }

  let reply = replies.join('\n\n');
  if (stop === 'refusal') reply = reply || 'Sorry, I can’t help with that one.';
  if (stop === 'max_tokens') reply = `${reply}\n\n(I ran out of room there. Ask me to carry on.)`.trim();
  const proposal = suggested.ops.length ? suggested : null;
  if (!reply) reply = proposal ? 'Here’s what I’d change. Does that work?' : changes.length ? 'Done.' : 'Sorry, I didn’t catch that. Could you say it another way?';
  if (proposal) await replacePending(db);
  const out = await db
    .from('coach_chat')
    .insert({ user_id: userId, role: 'assistant', content: reply.slice(0, 12000), changes, proposal })
    .select(CHAT_COLUMNS)
    .single();
  if (out.error) console.error('Failed to save the reply:', out.error.message);
  return json({ reply: out.data ?? { role: 'assistant', content: reply, changes, proposal, created_at: new Date().toISOString() }, changes });
});
