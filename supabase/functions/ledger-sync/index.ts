// Supabase Edge Function: two-way sync with Ledger. See docs/ledger-sync.md.
//
// From the app (signed in): { action: "status" } or { action: "push", snapshot } —
//   forwards the day's snapshot to Ledger, signed, unless it hasn't changed.
// From Ledger (x-sync-timestamp + x-sync-signature, HMAC-SHA256 of "<ts>.<body>"):
//   one day of Ledger's training, meals ticked done, weight, food typed in Ledger
//   (diaryAdded) and Ledger's Food Plan (foodPlan); applies only differences, logs each food
//   line once and reads each plan line once (both by AI).
//
// Secrets: LEDGER_SYNC_SECRET (shared with Ledger), LEDGER_SYNC_URL (Ledger's endpoint),
// ANTHROPIC_API_KEY (for food typed in Ledger).
// Optional: LEDGER_USER_ID (the aCcountable user Ledger's days belong to; otherwise the
// user who last pushed), LEDGER_TIMEZONE (for "now" on food typed in Ledger; default
// Europe/London), DAILY_SCAN_LIMIT (shared AI limit, default 60 a day).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { estimateDiary } from './diary-ai.ts';
import { readFoodPlan } from './plan-ai.ts';
import {
  cleanFoodPlan,
  clockMinutes,
  foodPlanSlots,
  checksToTick,
  isInbound,
  latestTrend,
  newDiary,
  planFoodPlan,
  planInbound,
  sign,
  verify,
  withDiary,
  type DiaryFood,
  type FoodPlanLine,
  type PlanMealRow,
  type Session,
  type SentMeal,
} from './logic.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const SECRET = Deno.env.get('LEDGER_SYNC_SECRET') ?? '';
const LEDGER_URL = Deno.env.get('LEDGER_SYNC_URL') ?? '';
const configured = () => SECRET.length >= 16 && /^https:\/\//.test(LEDGER_URL);

const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const SESSION_COLS = 'id,date,activity,duration_min,actual_duration_min,actual_kcal,start_time,external_ref';

function amount(unitName: string | null, unitG: number | null, grams: number) {
  const g = Math.round(grams * 10) / 10;
  if (unitName && unitG) {
    const n = Math.round((grams / unitG) * 10) / 10;
    return `${n} ${n === 1 ? unitName : `${unitName}s`} · ${g} g`;
  }
  return `${g} g`;
}

// ───────────── from Ledger ─────────────

async function fromLedger(raw: string, req: Request) {
  const ok = await verify(SECRET, req.headers.get('x-sync-timestamp'), req.headers.get('x-sync-signature'), raw);
  if (!ok) return json({ error: 'Bad signature' }, 401);
  let inbound: unknown;
  try {
    inbound = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (!isInbound(inbound)) return json({ error: 'Expected { v: 1, origin: "ledger", date, training, mealsDone, weightKg }' }, 400);

  const db = admin();
  const userId = Deno.env.get('LEDGER_USER_ID') || (await ownerFromState(db));
  if (!userId) return json({ error: 'aCcountable hasn’t synced with Ledger yet: open aCcountable once.' }, 409);
  const date = inbound.date;

  const [sessionsRes, weighRes, stateRes] = await Promise.all([
    db.from('training_sessions').select(SESSION_COLS).eq('user_id', userId).eq('date', date),
    db.from('weigh_ins').select('weight_kg').eq('user_id', userId).eq('date', date).maybeSingle(),
    db.from('ledger_sync_state').select('last_sent').eq('user_id', userId).eq('date', date).maybeSingle(),
  ]);
  if (sessionsRes.error) return json({ error: sessionsRes.error.message }, 500);
  const sentMeals = ((stateRes.data?.last_sent as { meals?: SentMeal[] } | null)?.meals ?? []) as SentMeal[];
  const changes = planInbound(
    inbound,
    (sessionsRes.data ?? []) as Session[],
    weighRes.data ? Number(weighRes.data.weight_kg) : null,
    sentMeals,
  );

  for (const s of changes.insert) {
    const r = await db.from('training_sessions').insert({
      user_id: userId,
      date,
      activity: s.activity,
      duration_min: s.duration_min,
      intensity: 'moderate',
      start_time: s.start_time,
      external_ref: s.external_ref,
      notes: 'From Ledger',
    });
    if (r.error) console.error('insert session', r.error.message);
  }
  for (const u of changes.update) {
    const r = await db.from('training_sessions').update(u.patch).eq('user_id', userId).eq('id', u.id);
    if (r.error) console.error('update session', r.error.message);
  }
  if (changes.remove.length) {
    const r = await db.from('training_sessions').delete().eq('user_id', userId).in('id', changes.remove);
    if (r.error) console.error('remove sessions', r.error.message);
  }

  if (changes.weightKg != null) {
    const r = await db.from('weigh_ins').upsert({ user_id: userId, date, weight_kg: changes.weightKg }, { onConflict: 'user_id,date' });
    if (r.error) console.error('weigh-in', r.error.message);
    // Keep the profile's weight (which drives targets) on the smoothed trend, as the app does.
    const since = new Date(Date.parse(date) - 90 * 86_400_000).toISOString().slice(0, 10);
    const all = await db.from('weigh_ins').select('date,weight_kg').eq('user_id', userId).eq('official', true).gte('date', since);
    const trend = latestTrend((all.data ?? []).map((w) => ({ date: w.date, weight_kg: Number(w.weight_kg) })));
    if (trend != null) await db.from('profiles').update({ weight_kg: Math.round(trend * 10) / 10 }).eq('id', userId);
  }

  let logged = 0;
  if (changes.log.length) {
    const ids = changes.log.map((l) => l.planItemId);
    const items = await db.from('plan_items').select('*').eq('user_id', userId).in('id', ids).is('logged_entry_id', null);
    for (const item of items.data ?? []) {
      const grams = changes.log.find((l) => l.planItemId === item.id)!.grams;
      const f = grams / 100;
      const r1 = (n: number) => Math.round(n * 10) / 10;
      const entry = await db
        .from('food_entries')
        .insert({
          user_id: userId,
          date: item.date,
          meal: item.meal,
          name: item.name,
          serving: amount(item.unit_name, item.unit_g == null ? null : Number(item.unit_g), grams),
          kcal: Math.round(Number(item.kcal_100g) * f),
          protein_g: r1(Number(item.protein_100g) * f),
          carbs_g: r1(Number(item.carbs_100g) * f),
          fat_g: r1(Number(item.fat_100g) * f),
          grams: r1(grams),
          source: item.source === 'usda' || item.source === 'off' ? item.source : 'manual',
          source_ref: item.source_ref,
          ai_confidence: null,
        })
        .select('id')
        .single();
      if (entry.error) {
        console.error('log planned food', entry.error.message);
        continue;
      }
      await db.from('plan_items').update({ logged_entry_id: entry.data.id }).eq('id', item.id);
      logged++;
    }
  }

  // Food typed in Ledger: each line logged once, calories worked out from the words.
  const diary = await logDiary(db, userId, date, inbound.diaryAdded);

  // Ledger's Food Plan: its meals become the day's planned meals (Ledger's plan wins).
  const plan = await applyFoodPlan(db, userId, date, cleanFoodPlan((inbound as { foodPlan?: unknown }).foodPlan));

  // Coaches' checklist items ticked in Ledger (only ones sent as not done, for a linked coach).
  let ticked = 0;
  const lastChecklist = (stateRes.data?.last_sent as { checklist?: unknown } | null)?.checklist;
  for (const t of checksToTick(inbound.checklistDone, lastChecklist)) {
    // Their own lists (tasks a coach gave in person) have themselves as the coach.
    if (t.coachId !== userId) {
      const linked = await db.from('coach_links').select('owner_id').eq('owner_id', userId).eq('coach_id', t.coachId).maybeSingle();
      if (!linked.data) continue;
    }
    const r = await db
      .from('checklist_ticks')
      .upsert({ owner_id: userId, coach_id: t.coachId, item_id: t.itemId, period: t.period }, { onConflict: 'owner_id,coach_id,item_id,period', ignoreDuplicates: true });
    if (r.error) console.error('checklist tick', r.error.message);
    else ticked++;
  }

  await db
    .from('ledger_sync_state')
    .upsert({ user_id: userId, date, last_received: inbound, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' });

  // Tell Ledger straight away (its lines show "sending" until aCcountable's next day arrives).
  if (diary.logged.length) {
    const echo = echoDiary(db, userId, date, diary.logged, diary.labelOf);
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (runtime) runtime.waitUntil(echo);
    else await echo;
  }

  const applied = {
    added: changes.insert.length,
    updated: changes.update.length,
    removed: changes.remove.length,
    weight: changes.weightKg != null,
    logged,
    foodAdded: diary.logged.length,
    plannedMeals: plan.meals,
    checklistTicked: ticked,
  };
  // Lines that couldn't be logged stay pending in Ledger, which sends them again; logged refs are skipped.
  if (diary.error) return json({ ok: false, error: diary.error, applied }, diary.status ?? 502);
  // Lines that couldn't be read are read again when Ledger next sends the day.
  if (plan.error) return json({ ok: false, error: plan.error, applied }, plan.status ?? 502);
  return json({ ok: true, applied });
}

const CLASSIC_MEALS = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snack', label: 'Snacks' },
];
const MEAL_KEYS = ['breakfast', 'lunch', 'dinner', 'snack', 'meal5', 'meal6'];

/** Local date and HH:MM in the person's time zone. */
function localNow(): { date: string; hhmm: string; minutes: number } {
  const tz = Deno.env.get('LEDGER_TIMEZONE') || 'Europe/London';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hhmm: `${parts.hour}:${parts.minute}`, minutes };
}

async function logDiary(
  db: SupabaseClient,
  userId: string,
  date: string,
  added: unknown,
): Promise<{ logged: DiaryFood[]; labelOf: (meal: string) => string; error?: string; status?: number }> {
  const none = { logged: [] as DiaryFood[], labelOf: (m: string) => m };
  if (!Array.isArray(added) || added.length === 0) return none;

  const existing = await db
    .from('food_entries')
    .select('source_ref')
    .eq('user_id', userId)
    .eq('date', date)
    .like('source_ref', 'ledger:diary:%');
  const lines = newDiary(added, date, new Set((existing.data ?? []).map((r) => r.source_ref as string)));
  if (lines.length === 0) return none;

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return { ...none, error: 'Server is missing ANTHROPIC_API_KEY', status: 500 };
  const limit = Number(Deno.env.get('DAILY_SCAN_LIMIT') ?? '60');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from('ai_scans').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since);
  if ((count ?? 0) >= limit) return { ...none, error: `Daily AI limit reached (${limit})`, status: 429 };

  const profile = await db.from('profiles').select('meal_slots').eq('id', userId).maybeSingle();
  const stored = profile.data?.meal_slots as { key: string; label: string }[] | null;
  const meals = Array.isArray(stored) && stored.length
    ? stored.filter((m) => MEAL_KEYS.includes(m.key) && typeof m.label === 'string')
    : CLASSIC_MEALS;
  const labelOf = (key: string) => meals.find((m) => m.key === key)?.label ?? CLASSIC_MEALS.find((m) => m.key === key)?.label ?? key;
  const now = localNow();
  const sameDay = now.date === date;

  let estimate;
  try {
    estimate = await estimateDiary(apiKey, lines, meals.length ? meals : CLASSIC_MEALS, sameDay ? now.hhmm : null);
  } catch (e) {
    console.error('diary estimate failed:', e instanceof Error ? e.message : e);
    return { ...none, labelOf, error: 'Couldn’t work out the calories just now', status: 502 };
  }
  const usage = await db.from('ai_scans').insert({
    user_id: userId,
    model: estimate.model,
    kind: 'plan',
    input_tokens: estimate.inputTokens,
    output_tokens: estimate.outputTokens,
  });
  if (usage.error) console.error('Failed to log AI usage:', usage.error.message);

  const logged: DiaryFood[] = [];
  for (const f of estimate.foods) {
    const r = await db.from('food_entries').insert({
      user_id: userId,
      date,
      meal: f.meal,
      name: f.name,
      serving: f.serving,
      kcal: f.kcal,
      protein_g: f.protein_g,
      carbs_g: f.carbs_g,
      fat_g: f.fat_g,
      grams: f.grams,
      source: 'manual',
      source_ref: f.ref,
      ai_confidence: f.confidence,
      eaten_at: sameDay ? now.minutes : null,
    });
    // A duplicate ref (sent twice at once) is refused by the unique index: already logged.
    if (r.error) {
      if (!/duplicate|unique/i.test(r.error.message)) console.error('log Ledger food', r.error.message);
      continue;
    }
    logged.push(f);
  }
  return { logged, labelOf };
}

/**
 * Ledger's Food Plan for the day. Lines still to eat fill the meal slots in time order, each
 * with its foods (read by AI; unchanged lines aren't read again), replacing the day's other
 * not-yet-eaten planned foods, such as a day type's. Foods already eaten stay as they are.
 */
/**
 * Claims the day's Food Plan, waiting up to ~40 s for another send of the same day to finish.
 * A claim older than 2 minutes (a send that died) is taken over. False: still busy, or no table yet.
 */
async function claimPlan(db: SupabaseClient, userId: string, date: string): Promise<boolean | null> {
  for (let tries = 0; tries < 40; tries++) {
    await db
      .from('ledger_plan_locks')
      .delete()
      .eq('user_id', userId)
      .eq('date', date)
      .lt('locked_at', new Date(Date.now() - 120_000).toISOString());
    const r = await db.from('ledger_plan_locks').insert({ user_id: userId, date });
    if (!r.error) return true;
    // Before the migration: carry on without a claim.
    if (r.error.code === '42P01' || /does not exist|schema cache/i.test(r.error.message)) return null;
    await new Promise((res) => setTimeout(res, 1000));
  }
  return false;
}

async function applyFoodPlan(
  db: SupabaseClient,
  userId: string,
  date: string,
  lines: FoodPlanLine[] | null,
): Promise<{ meals: number; error?: string; status?: number }> {
  if (lines == null) return { meals: 0 };
  const claim = await claimPlan(db, userId, date);
  if (claim === false) return { meals: 0, error: 'Still updating this day’s food plan. Try again shortly.', status: 503 };
  try {
    return await applyFoodPlanNow(db, userId, date, lines);
  } finally {
    if (claim) await db.from('ledger_plan_locks').delete().eq('user_id', userId).eq('date', date);
  }
}

async function applyFoodPlanNow(
  db: SupabaseClient,
  userId: string,
  date: string,
  lines: FoodPlanLine[],
): Promise<{ meals: number; error?: string; status?: number }> {
  const [mealsRes, itemsRes, eatenRes, profile] = await Promise.all([
    db.from('plan_meals').select('meal,name,minutes,ledger_line_id,line_text').eq('user_id', userId).eq('date', date),
    db.from('plan_items').select('id,meal,position').eq('user_id', userId).eq('date', date).is('logged_entry_id', null),
    db.from('plan_items').select('meal').eq('user_id', userId).eq('date', date).not('logged_entry_id', 'is', null),
    db.from('profiles').select('meal_slots').eq('id', userId).maybeSingle(),
  ]);
  // Before the plan_meals migration: nothing to do yet.
  if (mealsRes.error) return { meals: 0 };
  const existing = (mealsRes.data ?? []) as PlanMealRow[];
  const items = (itemsRes.data ?? []) as { id: string; meal: string; position: number }[];
  const stored = profile.data?.meal_slots as { key: string }[] | null;
  const configured = Array.isArray(stored) && stored.length ? stored.map((m) => m.key) : ['breakfast', 'lunch', 'dinner', 'snack'];
  const ledgerSlots = new Set(existing.filter((r) => r.ledger_line_id).map((r) => r.meal));

  const eatenSlots = [...new Set(((eatenRes.data ?? []) as { meal: string }[]).map((r) => r.meal))];
  const changes = planFoodPlan(lines, existing, foodPlanSlots(configured), eatenSlots);
  if (changes.unchanged) return { meals: changes.meals.length };

  // Foods of unchanged lines move with their line; everything else not yet eaten goes
  // (all of it when Ledger has a plan, else just what came from Ledger).
  const kept = new Map<string, string[]>();
  for (const m of changes.meals) {
    if (m.keepFrom) kept.set(m.meal, items.filter((i) => i.meal === m.keepFrom).map((i) => i.id));
  }
  const keptIds = new Set([...kept.values()].flat());
  const drop = items.filter((i) => !keptIds.has(i.id) && (changes.replaceAll || ledgerSlots.has(i.meal))).map((i) => i.id);
  if (drop.length) {
    const r = await db.from('plan_items').delete().eq('user_id', userId).in('id', drop);
    if (r.error) return { meals: 0, error: r.error.message, status: 500 };
  }
  for (const [meal, ids] of kept) {
    if (!ids.length) continue;
    const r = await db.from('plan_items').update({ meal }).eq('user_id', userId).in('id', ids);
    if (r.error) console.error('move planned foods', r.error.message);
  }

  // Read the new and changed lines.
  const toRead = changes.meals.filter((m) => !m.keepFrom).map((m) => m.line);
  let read: Awaited<ReturnType<typeof readFoodPlan>>['lines'] = [];
  let error: string | undefined;
  let status: number | undefined;
  if (toRead.length) {
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    const limit = Number(Deno.env.get('DAILY_SCAN_LIMIT') ?? '60');
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count } = await db.from('ai_scans').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since);
    if (!apiKey) [error, status] = ['Server is missing ANTHROPIC_API_KEY', 500];
    else if ((count ?? 0) >= limit) [error, status] = [`Daily AI limit reached (${limit})`, 429];
    else {
      try {
        const res = await readFoodPlan(apiKey, toRead);
        read = res.lines;
        const usage = await db.from('ai_scans').insert({
          user_id: userId,
          model: res.model,
          kind: 'plan',
          input_tokens: res.inputTokens,
          output_tokens: res.outputTokens,
        });
        if (usage.error) console.error('Failed to log AI usage:', usage.error.message);
      } catch (e) {
        console.error('food plan read failed:', e instanceof Error ? e.message : e);
        [error, status] = ['Couldn’t read the food plan just now', 502];
      }
    }
  }

  const position = Math.max(0, ...items.map((i) => i.position + 1));
  const rows: Record<string, unknown>[] = [];
  const mealRows: Record<string, unknown>[] = [];
  for (const m of changes.meals) {
    const was = m.keepFrom ? existing.find((r) => r.meal === m.keepFrom) : null;
    const got = read.find((x) => x.id === m.line.id);
    mealRows.push({
      user_id: userId,
      date,
      meal: m.meal,
      name: m.name,
      // Only a time written in Ledger: a guessed one would reorder the meals.
      minutes: clockMinutes(m.line.time),
      ledger_line_id: m.line.id,
      // Unread lines (the AI failed) keep no text, so they're read next time.
      line_text: was || got ? m.line.text : null,
    });
    (got?.foods ?? []).forEach((f) =>
      rows.push({
        user_id: userId,
        date,
        meal: m.meal,
        position: position + rows.length,
        name: f.name,
        kcal_100g: f.kcal_100g,
        protein_100g: f.protein_100g,
        carbs_100g: f.carbs_100g,
        fat_100g: f.fat_100g,
        // The amount planned is the amount: the planner doesn't resize Ledger's meals.
        min_g: f.grams,
        typical_g: f.grams,
        max_g: f.grams,
        unit_name: f.unit_name,
        unit_g: f.unit_g,
        fixed_g: null,
        source: 'ai',
        source_ref: null,
      }),
    );
  }
  if (rows.length) {
    const r = await db.from('plan_items').insert(rows);
    if (r.error) return { meals: 0, error: r.error.message, status: 500 };
  }
  const clear = await db.from('plan_meals').delete().eq('user_id', userId).eq('date', date);
  if (clear.error) return { meals: 0, error: clear.error.message, status: 500 };
  if (mealRows.length) {
    const r = await db.from('plan_meals').insert(mealRows);
    if (r.error) return { meals: 0, error: r.error.message, status: 500 };
  }
  return { meals: mealRows.length, error, status };
}

/** The day's saved step count (what Health gave), or null with none. */
async function stepsOn(db: SupabaseClient, userId: string, date: string): Promise<number | null> {
  const r = await db.from('daily_steps').select('steps').eq('user_id', userId).eq('date', date).maybeSingle();
  return r.data ? Math.round(Number(r.data.steps)) : null;
}

/**
 * Ledger reads only `steps` from a day marked `stepsOnly: true`, so a day never sent can get its
 * steps without its empty lists clearing anything. Off until Ledger's accountableSync with that
 * flag is deployed: before then Ledger would read the empty lists as a normal day.
 */
const STEPS_ONLY_LIVE = false;

/**
 * Days whose steps changed (after Health synced): each day sent before goes again with the new
 * count. A day never sent goes as a steps-only day (once Ledger takes them, see STEPS_ONLY_LIVE),
 * which isn't kept as the day last sent: the app still sends the whole day when it's next opened.
 */
async function sendSteps(db: SupabaseClient, userId: string, dates: string[]) {
  let sent = 0;
  for (const date of [...new Set(dates)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 14)) {
    const prev = await db.from('ledger_sync_state').select('last_sent').eq('user_id', userId).eq('date', date).maybeSingle();
    const last = prev.data?.last_sent as Record<string, unknown> | null;
    const steps = await stepsOn(db, userId, date);
    if (!last) {
      if (!STEPS_ONLY_LIVE || steps == null) continue;
      const out = await postToLedger(stepsOnlyDay(date, steps));
      if (!out.ok) return { sent, error: out.error };
      sent++;
      continue;
    }
    if (steps == null || last.steps === steps) continue;
    const snap = { ...last, steps };
    const out = await postToLedger(snap);
    if (!out.ok) return { sent, error: out.error };
    await db
      .from('ledger_sync_state')
      .upsert({ user_id: userId, date, last_sent: snap, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' });
    sent++;
  }
  return { sent, error: null };
}

/** A day carrying only its steps: Ledger ignores everything else on it. */
function stepsOnlyDay(date: string, steps: number) {
  return { v: 1, origin: 'accountable', date, stepsOnly: true, carbLevel: null, training: [], meals: [], nutrition: null, weightKg: null, steps };
}

/** Adds the new foods to the day last sent to Ledger and sends it (if aCcountable has sent that day). */
async function echoDiary(db: SupabaseClient, userId: string, date: string, foods: DiaryFood[], labelOf: (m: string) => string) {
  if (!configured()) return;
  const prev = await db.from('ledger_sync_state').select('last_sent').eq('user_id', userId).eq('date', date).maybeSingle();
  const last = prev.data?.last_sent as Record<string, unknown> | null;
  // Without a day sent before, the app sends the whole day when it's next opened.
  if (!last) return;
  const snap = { ...withDiary(last, foods, labelOf), steps: await stepsOn(db, userId, date) };
  const sent = await postToLedger(snap);
  if (sent.ok) {
    await db
      .from('ledger_sync_state')
      .upsert({ user_id: userId, date, last_sent: snap, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' });
  }
}

/** Sends one day to Ledger, signed. */
async function postToLedger(snap: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const payload = JSON.stringify(snap);
  const ts = String(Date.now());
  let res: Response;
  try {
    res = await fetch(LEDGER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sync-timestamp': ts, 'x-sync-signature': `sha256=${await sign(SECRET, ts, payload)}` },
      body: payload,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error('Ledger unreachable:', e instanceof Error ? e.message : e);
    return { ok: false, error: 'Ledger unreachable' };
  }
  if (!res.ok) {
    console.error('Ledger refused:', res.status, await res.text().catch(() => ''));
    return { ok: false, error: `Ledger returned ${res.status}` };
  }
  return { ok: true };
}

async function ownerFromState(db: SupabaseClient): Promise<string | null> {
  const r = await db.from('ledger_sync_state').select('user_id').not('last_sent', 'is', null).order('updated_at', { ascending: false }).limit(1);
  if (r.data?.[0]?.user_id) return r.data[0].user_id;
  // Before aCcountable has sent anything: a one-person project can only mean its one profile.
  const p = await db.from('profiles').select('id').limit(2);
  return p.data?.length === 1 ? p.data[0].id : null;
}

// ───────────── from the app ─────────────

async function fromApp(raw: string, req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in' }, 401);
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  if (userError || !userData.user) return json({ error: 'Not signed in' }, 401);

  let body: { action?: string; snapshot?: { v?: number; origin?: string; date?: string; steps?: number | null }; dates?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (body.action === 'status') return json({ configured: configured() });
  if (body.action !== 'push' && body.action !== 'steps') return json({ error: 'Unknown action' }, 400);
  if (!configured()) return json({ configured: false, sent: false });
  const db = admin();
  if (body.action === 'steps') {
    const dates = Array.isArray(body.dates) ? body.dates.filter((d): d is string => typeof d === 'string') : [];
    const r = await sendSteps(db, userData.user.id, dates);
    return r.error ? json({ configured: true, sent: r.sent, error: r.error }, 502) : json({ configured: true, sent: r.sent });
  }

  const snap = body.snapshot;
  if (!snap || snap.v !== 1 || snap.origin !== 'accountable' || !/^\d{4}-\d{2}-\d{2}$/.test(snap.date ?? '')) {
    return json({ error: 'Invalid snapshot' }, 400);
  }
  // Steps come from what's saved, so a screen opened earlier never sends an older count.
  snap.steps = await stepsOn(db, userData.user.id, snap.date!);
  const prev = await db.from('ledger_sync_state').select('last_sent').eq('user_id', userData.user.id).eq('date', snap.date!).maybeSingle();
  if (prev.data?.last_sent && JSON.stringify(prev.data.last_sent) === JSON.stringify(snap)) {
    return json({ configured: true, sent: false });
  }

  const sent = await postToLedger(snap);
  if (!sent.ok) return json({ configured: true, sent: false, error: sent.error }, 502);
  await db
    .from('ledger_sync_state')
    .upsert({ user_id: userData.user.id, date: snap.date, last_sent: snap, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' });
  return json({ configured: true, sent: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const raw = await req.text();
  return req.headers.get('x-sync-signature') ? fromLedger(raw, req) : fromApp(raw, req);
});
