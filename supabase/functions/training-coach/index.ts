// Supabase Edge Function: the in-app AI training coach. It chats with the person about their
// goals, builds a training plan for a set number of weeks (sessions with exercises, day by day),
// and adjusts it when they miss a day or do something else. Plans live in training_plans /
// plan_sessions; the conversation in coach_chat. Everything runs as the signed-in person (RLS).
//
// Secrets: ANTHROPIC_API_KEY (required), DAILY_SCAN_LIMIT (optional, shared with the other AI
// features, default 60 AI calls per user per day).

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import {
  addDays,
  CreatePlanSchema,
  expandPlan,
  issues,
  isoWeekday,
  mondayOf,
  TOOLS,
  UpdateSessionsSchema,
  type CreatePlanInput,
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

const RequestSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayLabel = (iso: string) => `${DAY[isoWeekday(iso)]} ${iso}`;

const SYSTEM_PROMPT = `You are the training coach inside aCcountable, a calorie and training app. You help the person plan and stick to training that fits their goals and what they enjoy, over a set period (usually 8, 10 or 12 weeks), and you adjust the plan with them as life happens.

How you work:
- Talk like a good personal coach: warm, direct, practical, British English, short paragraphs. No lectures, no hype.
- Before building a plan, make sure you know: their goal(s), how many days a week they can train and which days suit, how long sessions can be, what they enjoy and want to include (e.g. padel), their current level and any injuries, and the equipment they have (gym, home, courts). Ask for what's missing in one short message with a few questions, not one at a time. If they ask you to just make a plan, make sensible assumptions and say what they were.
- Build plans as phases (e.g. Base → Build → Peak) with a weekly template each, progressing load sensibly. Fit sessions on the days they gave. Include rest and recovery. Give strength sessions real exercises with sets, reps and effort (RPE), conditioning sessions clear intervals, and padel sessions a skill focus with drills (or "match play" with a focus). Keep session titles short.
- For fat loss alongside sport: combine strength (to keep muscle), conditioning and their sport; nutrition is handled elsewhere in the app, so only mention food briefly when it matters (e.g. fuelling a long match).
- Propose the outline in words first and create it with create_plan once they're happy, unless they've asked you to go ahead.
- When they miss a session, do something else, feel tired or sore, or their week changes: acknowledge it without guilt, then adjust the coming days with update_sessions (move, swap, shorten or drop sessions; mark missed ones skipped and replaced ones swapped). Don't cram missed work in; protect recovery and the key sessions.
- Logged training (from the app, Apple Health / Health Connect or WHOOP) is listed in the context. Use it to see what they actually did.
- After changing the plan, say briefly what you changed. Never invent session ids; use the ids in the context.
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
  const [profile, plan, logged, weighIns] = await Promise.all([
    db.from('profiles').select('display_name,sex,birth_date,height_cm,weight_kg,goal,goal_rate_kg_per_week,lifestyle').maybeSingle(),
    db.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'active').maybeSingle(),
    db
      .from('training_sessions')
      .select('date,activity,duration_min,intensity,whoop_activity,notes,actual_duration_min')
      .gte('date', from)
      .lte('date', today)
      .order('date'),
    db.from('weigh_ins').select('date,weight_kg').gte('date', addDays(today, -90)).order('date'),
  ]);
  const p = plan.data as PlanRow | null;
  const sessions = p
    ? (((await db.from('plan_sessions').select('id,date,position,activity,title,duration_min,intensity,focus,exercises,status,note').eq('plan_id', p.id).order('date').order('position')).data ??
        []) as PlanSessionRow[])
    : [];
  return { profile: profile.data as Record<string, unknown> | null, plan: p, sessions, logged: logged.data ?? [], weighIns: weighIns.data ?? [] };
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

  if (!ctx.plan) {
    lines.push('', 'They have no training plan yet.');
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
  return lines.join('\n');
}

interface Change {
  kind: 'plan' | 'add' | 'update' | 'remove';
  text: string;
}

async function createPlan(db: SupabaseClient, input: CreatePlanInput, today: string): Promise<{ result: string; changes: Change[] }> {
  if (input.start_date < addDays(today, -7)) return { result: 'start_date is too far in the past; start today or later.', changes: [] };
  const { sessions, weeks, endDate } = expandPlan(input);
  if (sessions.length === 0) return { result: 'That plan has no sessions. Add sessions to the phases.', changes: [] };
  // The current plan is kept for history; its sessions from the new start onwards that weren't done go.
  const old = await db.from('training_plans').select('id').eq('status', 'active').maybeSingle();
  if (old.data) {
    await db.from('plan_sessions').delete().eq('plan_id', old.data.id).eq('status', 'planned').gte('date', input.start_date);
    const archived = await db.from('training_plans').update({ status: 'archived' }).eq('id', old.data.id);
    if (archived.error) throw new Error(archived.error.message);
  }
  const plan = await db
    .from('training_plans')
    .insert({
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
    result: `Created "${input.name}": ${weeks} weeks, ${sessions.length} sessions, ${dayLabel(input.start_date)} to ${dayLabel(endDate)}.`,
    changes: [{ kind: 'plan', text: `New plan: ${input.name} · ${weeks} weeks from ${dayLabel(input.start_date)}` }],
  };
}

async function updateSessions(db: SupabaseClient, input: UpdateSessionsInput): Promise<{ result: string; changes: Change[] }> {
  const plan = await db.from('training_plans').select('id').eq('status', 'active').maybeSingle();
  if (!plan.data) return { result: 'There is no current plan to change. Use create_plan first.', changes: [] };
  const existing = new Map(
    (((await db.from('plan_sessions').select('id,date,title').eq('plan_id', plan.data.id)).data ?? []) as { id: string; date: string; title: string }[]).map((s) => [s.id, s]),
  );
  const changes: Change[] = [];
  const problems: string[] = [];
  for (const c of input.changes) {
    if (c.op === 'add') {
      const { op: _op, ...fields } = c;
      const res = await db.from('plan_sessions').insert({ ...fields, plan_id: plan.data.id, position: 9 });
      if (res.error) problems.push(`add ${c.title}: ${res.error.message}`);
      else changes.push({ kind: 'add', text: `Added ${c.title} on ${dayLabel(c.date)}` });
      continue;
    }
    const s = existing.get(c.id);
    if (!s) {
      problems.push(`${c.op} ${c.id}: no session with that id in the current plan`);
      continue;
    }
    if (c.op === 'remove') {
      const res = await db.from('plan_sessions').delete().eq('id', c.id);
      if (res.error) problems.push(`remove ${s.title}: ${res.error.message}`);
      else changes.push({ kind: 'remove', text: `Removed ${s.title} (${dayLabel(s.date)})` });
      continue;
    }
    const { op: _op, id: _id, ...patch } = c;
    const res = await db.from('plan_sessions').update(patch).eq('id', c.id);
    if (res.error) {
      problems.push(`update ${s.title}: ${res.error.message}`);
      continue;
    }
    const title = patch.title ?? s.title;
    changes.push({
      kind: 'update',
      text:
        patch.status && patch.status !== 'planned'
          ? `Marked ${title} (${dayLabel(s.date)}) as ${patch.status}`
          : patch.date && patch.date !== s.date
            ? `Moved ${title} to ${dayLabel(patch.date)}`
            : `Updated ${title} (${dayLabel(patch.date ?? s.date)})`,
    });
  }
  return {
    result: `${changes.length} change${changes.length === 1 ? '' : 's'} made.${problems.length ? ` Problems: ${problems.join('; ')}` : ''}`,
    changes,
  };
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
            out = parsed.success ? await updateSessions(db, parsed.data) : { result: `Invalid input: ${issues(parsed.error)}`, changes: [] };
          } else out = { result: `Unknown tool ${b.name}`, changes: [] };
        } catch (e) {
          out = { result: `Failed: ${e instanceof Error ? e.message : String(e)}`, changes: [] };
        }
        changes.push(...out.changes);
        results.push({ type: 'tool_result', tool_use_id: b.id, content: out.result, is_error: out.changes.length === 0 && /^(Invalid|Failed|Unknown|There is no)/.test(out.result) });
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
  if (!reply) reply = changes.length ? 'Done.' : 'Sorry, I didn’t catch that. Could you say it another way?';
  const out = await db
    .from('coach_chat')
    .insert({ user_id: userId, role: 'assistant', content: reply.slice(0, 12000), changes })
    .select('id,role,content,changes,created_at')
    .single();
  if (out.error) console.error('Failed to save the reply:', out.error.message);
  return json({ reply: out.data ?? { role: 'assistant', content: reply, changes, created_at: new Date().toISOString() }, changes });
});
