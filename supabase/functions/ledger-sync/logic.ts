// Pure parts of the Ledger sync: request signing and deciding what an incoming
// day from Ledger changes in aCcountable. See docs/ledger-sync.md.

export type LedgerType = 'padel' | 'resistance' | 'cardio' | 'hiit' | 'yoga';
export type Activity = 'run' | 'cycle' | 'swim' | 'strength' | 'hiit' | 'row' | 'sport' | 'padel' | 'tennis' | 'walk' | 'yoga' | 'other';

const TO_LEDGER: Record<Activity, LedgerType> = {
  padel: 'padel', tennis: 'padel', strength: 'resistance', hiit: 'hiit', yoga: 'yoga',
  run: 'cardio', cycle: 'cardio', swim: 'cardio', row: 'cardio', walk: 'cardio', sport: 'cardio', other: 'cardio',
};
const FROM_LEDGER: Record<LedgerType, Activity> = { padel: 'padel', resistance: 'strength', hiit: 'hiit', yoga: 'yoga', cardio: 'other' };
export const toLedgerType = (a: string): LedgerType => TO_LEDGER[a as Activity] ?? 'cardio';
export const fromLedgerType = (t: string): Activity => FROM_LEDGER[t as LedgerType] ?? 'other';

// ───────────── signing ─────────────

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 of "<timestamp>.<body>", hex. */
export async function sign(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${body}`)));
}

/** Checks the signature and that the timestamp is within 5 minutes. */
export async function verify(secret: string, timestamp: string | null, signature: string | null, body: string, now = Date.now()): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  const t = Number(timestamp);
  if (!Number.isFinite(t) || Math.abs(now - t) > 5 * 60 * 1000) return false;
  const expected = await sign(secret, timestamp, body);
  const given = signature.replace(/^sha256=/, '');
  if (expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// ───────────── applying a day from Ledger ─────────────

export interface InTraining {
  ref: string;
  type: string;
  title?: string;
  startTime: string | null;
  durationMin: number;
}

export interface Inbound {
  v: 1;
  origin: 'ledger';
  date: string;
  training: InTraining[];
  mealsDone: string[];
  weightKg: number | null;
  /** Food Shaun typed in Ledger: additions only, each logged once by its ref. */
  diaryAdded?: DiaryAdd[];
  /** Refs of coaches' checklist items ticked done in Ledger. */
  checklistDone?: string[];
}

export interface DiaryAdd {
  ref: string;
  text: string;
}

export interface Session {
  id: string;
  date: string;
  activity: string;
  duration_min: number;
  actual_duration_min: number | null;
  actual_kcal: number | null;
  start_time: string | null;
  external_ref: string | null;
}

export interface SentMeal {
  ref: string;
  planned: { planItemId: string; grams: number }[];
}

export interface Changes {
  insert: { activity: Activity; duration_min: number; start_time: string | null; external_ref: string }[];
  update: { id: string; patch: Partial<Pick<Session, 'activity' | 'duration_min' | 'start_time'>> }[];
  remove: string[];
  weightKg: number | null;
  log: { planItemId: string; grams: number }[];
}

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

const isInbound = (x: unknown): x is Inbound => {
  const o = x as Inbound;
  return !!o && o.v === 1 && o.origin === 'ledger' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && Array.isArray(o.training) && Array.isArray(o.mealsDone);
};
export { isInbound };

const CHECK_REF = /^acc:check:([0-9a-f-]{36}):([A-Za-z0-9_-]{1,40}):(\d{4}-\d{2}-\d{2})$/;

/**
 * Checklist items ticked in Ledger that aCcountable last sent as not done: ticks to add. Like
 * meals, only ticks are taken (unticking happens in aCcountable), and an item already sent as
 * done is skipped, so a stale day from Ledger can't undo a change made since.
 */
export function checksToTick(done: unknown, lastSent: unknown): { coachId: string; itemId: string; period: string }[] {
  if (!Array.isArray(done)) return [];
  const sent = Array.isArray(lastSent) ? (lastSent as { ref?: unknown; done?: unknown }[]) : [];
  const open = new Set(sent.filter((s) => s && s.done === false && typeof s.ref === 'string').map((s) => s.ref as string));
  const out: { coachId: string; itemId: string; period: string }[] = [];
  for (const ref of new Set(done.filter((r): r is string => typeof r === 'string'))) {
    const m = CHECK_REF.exec(ref);
    if (m && open.has(ref)) out.push({ coachId: m[1], itemId: m[2], period: m[3] });
  }
  return out;
}

/**
 * What an incoming day from Ledger changes. Only differences produce changes, so the
 * echo of what aCcountable just sent changes nothing.
 * - Ledger's own sessions ("ledger:…") are added, updated, or removed when Ledger drops them
 *   (unless their burn was confirmed).
 * - aCcountable's sessions ("acc:session:<id>") get Ledger's edits to time, length and type;
 *   they are never deleted from Ledger.
 * - A weight that differs from the day's weigh-in is recorded.
 * - A meal ticked done logs the planned foods that were sent for it, at the amounts sent.
 */
export function planInbound(inbound: Inbound, sessions: Session[], weighInKg: number | null, sentMeals: SentMeal[]): Changes {
  const changes: Changes = { insert: [], update: [], remove: [], weightKg: null, log: [] };
  const day = sessions.filter((s) => s.date === inbound.date);
  const seen = new Set<string>();

  for (const t of inbound.training) {
    seen.add(t.ref);
    const duration = Math.max(1, Math.min(1440, Math.round(t.durationMin || 0) || 60));
    const start = hhmm(t.startTime);
    const ours = t.ref.startsWith('acc:session:') ? day.find((s) => `acc:session:${s.id}` === t.ref) : day.find((s) => s.external_ref === t.ref);
    if (!ours) {
      if (!t.ref.startsWith('acc:session:')) {
        changes.insert.push({ activity: fromLedgerType(t.type), duration_min: duration, start_time: start, external_ref: t.ref });
      }
      continue;
    }
    const patch: Changes['update'][number]['patch'] = {};
    if (hhmm(ours.start_time) !== start) patch.start_time = start;
    if (ours.actual_duration_min == null && ours.duration_min !== duration) patch.duration_min = duration;
    if (toLedgerType(ours.activity) !== t.type) patch.activity = fromLedgerType(t.type);
    if (Object.keys(patch).length) changes.update.push({ id: ours.id, patch });
  }
  for (const s of day) {
    if (s.external_ref && s.external_ref.startsWith('ledger:') && !seen.has(s.external_ref) && s.actual_kcal == null) {
      changes.remove.push(s.id);
    }
  }

  if (inbound.weightKg != null && inbound.weightKg >= 30 && inbound.weightKg <= 300) {
    if (weighInKg == null || Math.abs(weighInKg - inbound.weightKg) > 0.05) changes.weightKg = Math.round(inbound.weightKg * 100) / 100;
  }

  for (const ref of inbound.mealsDone) {
    const meal = sentMeals.find((m) => m.ref === ref);
    if (meal) changes.log.push(...meal.planned);
  }
  return changes;
}

/** Smoothed weight trend (the app's EWMA, alpha 0.1 per day) at the latest weigh-in. */
export function latestTrend(weighIns: { date: string; weight_kg: number }[], alpha = 0.1): number | null {
  const sorted = [...weighIns].sort((a, b) => a.date.localeCompare(b.date));
  let trend: number | null = null;
  let prev: string | null = null;
  for (const w of sorted) {
    if (trend == null) trend = w.weight_kg;
    else {
      const gap = Math.max(1, Math.round((Date.parse(w.date) - Date.parse(prev!)) / 86_400_000));
      trend += (1 - Math.pow(1 - alpha, gap)) * (w.weight_kg - trend);
    }
    prev = w.date;
  }
  return trend;
}

// ───────────── food added in Ledger ─────────────

const DIARY_REF = /^ledger:diary:\d{4}-\d{2}-\d{2}:[A-Za-z0-9_.:-]{1,100}$/;

/**
 * The entries from `diaryAdded` still to log: well-formed, for this day, not logged before
 * (by ref), each ref once, at most 40 a day.
 */
export function newDiary(added: unknown, date: string, alreadyLogged: Set<string>): DiaryAdd[] {
  if (!Array.isArray(added)) return [];
  const out: DiaryAdd[] = [];
  const seen = new Set<string>();
  for (const x of added) {
    const ref = typeof x?.ref === 'string' ? x.ref.trim() : '';
    const text = typeof x?.text === 'string' ? x.text.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    if (!DIARY_REF.test(ref) || !ref.startsWith(`ledger:diary:${date}:`) || !text) continue;
    if (seen.has(ref) || alreadyLogged.has(ref)) continue;
    seen.add(ref);
    out.push({ ref, text });
    if (out.length >= 40) break;
  }
  return out;
}

export interface DiaryFood {
  ref: string;
  meal: string;
  name: string;
  serving: string | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  grams: number | null;
  confidence: 'low' | 'medium' | 'high';
}

const clampNum = (n: unknown, max: number) => {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return Math.min(max, Math.max(0, v));
};
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The AI's estimate for one line, made safe to store; null if it doesn't match a line sent. */
export function normalizeDiaryFood(raw: Record<string, unknown>, lines: DiaryAdd[], mealKeys: string[]): DiaryFood | null {
  const line = lines.find((l) => l.ref === raw.ref);
  if (!line) return null;
  const clean = (t: unknown, max: number) => (typeof t === 'string' ? t.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const name = clean(raw.name, 200) || line.text.slice(0, 200);
  const serving = clean(raw.serving, 200) || null;
  const meal = mealKeys.includes(String(raw.meal)) ? String(raw.meal) : mealKeys[mealKeys.length - 1];
  const grams = clampNum(raw.grams, 5000);
  const confidence = raw.confidence === 'high' || raw.confidence === 'medium' ? raw.confidence : 'low';
  return {
    ref: line.ref,
    meal,
    name,
    serving,
    kcal: Math.round(clampNum(raw.kcal, 5000)),
    protein_g: r1(clampNum(raw.protein_g, 500)),
    carbs_g: r1(clampNum(raw.carbs_g, 1000)),
    fat_g: r1(clampNum(raw.fat_g, 500)),
    grams: grams > 0 ? r1(grams) : null,
    confidence,
  };
}

interface SentFood {
  name: string;
  amount: string;
  kcal: number;
  done: boolean;
}
interface SentMealFull {
  ref: string;
  name: string;
  time: string | null;
  tag: string | null;
  kcal: number;
  done: boolean;
  foods: SentFood[];
  planned: { planItemId: string; grams: number }[];
}
interface SentNutrition {
  eatenKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  targetKcal: number;
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
  dayType: string | null;
  diaryOnly: boolean;
  diary: string[];
}

/**
 * The day last sent to Ledger with newly logged foods added: each in its meal, in the day's
 * totals and as a diary line (in the app's own format), so Ledger sees them straight away.
 * The app sends the full day the next time it's opened.
 */
export function withDiary(
  lastSent: Record<string, unknown>,
  foods: DiaryFood[],
  labelOf: (meal: string) => string,
): Record<string, unknown> {
  const date = String(lastSent.date);
  const meals = (Array.isArray(lastSent.meals) ? lastSent.meals : []) as SentMealFull[];
  const nextMeals = meals.map((m) => ({ ...m, foods: [...m.foods] }));
  const n = (lastSent.nutrition as SentNutrition | null) ?? {
    eatenKcal: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    targetKcal: 0,
    targetProteinG: 0,
    targetCarbsG: 0,
    targetFatG: 0,
    dayType: null,
    diaryOnly: false,
    diary: [],
  };
  const nutrition: SentNutrition = { ...n, diary: [...n.diary] };
  for (const f of foods) {
    const ref = `acc:meal:${date}:${f.meal}`;
    let meal = nextMeals.find((m) => m.ref === ref);
    if (!meal) {
      meal = { ref, name: labelOf(f.meal), time: null, tag: null, kcal: 0, done: false, foods: [], planned: [] };
      nextMeals.push(meal);
    }
    meal.foods.push({ name: f.name, amount: f.serving ?? '', kcal: f.kcal, done: true });
    meal.kcal += f.kcal;
    meal.done = meal.planned.length === 0;
    nutrition.eatenKcal = Math.round(nutrition.eatenKcal + f.kcal);
    nutrition.proteinG = Math.round(nutrition.proteinG + f.protein_g);
    nutrition.carbsG = Math.round(nutrition.carbsG + f.carbs_g);
    nutrition.fatG = Math.round(nutrition.fatG + f.fat_g);
    nutrition.diary.push(`${labelOf(f.meal)}: ${f.name}${f.serving ? ` · ${f.serving}` : ''} (${f.kcal} kcal)`);
  }
  return { ...lastSent, meals: nextMeals, nutrition };
}

// ───────────── Ledger's Food Plan ─────────────

/** One line of Ledger's own Food Plan: one meal, e.g. "08:00 Breakfast: 3 eggs, 2 slices toast". */
export interface FoodPlanLine {
  id: string;
  text: string;
  time: string | null;
  done: boolean;
}

/** A planned meal group as stored (plan_meals). */
export interface PlanMealRow {
  meal: string;
  name: string;
  minutes: number | null;
  ledger_line_id: string | null;
  line_text: string | null;
}

// Ledger's ids (l3k9x2ab, 2026-12-22_m0): anything printable, as they're only compared.
const LINE_ID = /^[^\u0000-\u001f<>]{1,120}$/;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "08:30" → 510; null for anything else. */
export function clockMinutes(t: unknown): number | null {
  const m = typeof t === 'string' ? HHMM.exec(t.trim().slice(0, 5)) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * Ledger's Food Plan lines, made safe (each id once, at most 20). Null when Ledger didn't send
 * the field at all (an older Ledger), which changes nothing; [] means no food plan that day.
 */
export function cleanFoodPlan(x: unknown): FoodPlanLine[] | null {
  if (!Array.isArray(x)) return null;
  const out: FoodPlanLine[] = [];
  const seen = new Set<string>();
  for (const l of x) {
    const id = typeof l?.id === 'string' ? l.id.trim() : '';
    const text = typeof l?.text === 'string' ? l.text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
    if (!LINE_ID.test(id) || !text || seen.has(id)) continue;
    seen.add(id);
    const minutes = clockMinutes(l.time);
    const time = minutes == null ? null : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    out.push({ id, text, time, done: !!l.done });
    if (out.length >= 20) break;
  }
  return out;
}

export interface FoodPlanChanges {
  /** Nothing to do: the plan already matches these lines. */
  unchanged: boolean;
  /**
   * Each line still to eat, with the meal slot it fills. `keepFrom`: the slot its foods are in
   * now (the line hasn't changed), else null (read the line).
   */
  meals: { meal: string; line: FoodPlanLine; keepFrom: string | null; name: string }[];
  /** Whether the day's other not-yet-eaten planned foods go (Ledger's plan wins, while it has meals to eat). */
  replaceAll: boolean;
}

/**
 * How Ledger's Food Plan changes the day's plan. Lines still to eat fill the person's meal
 * slots in time order (lines without a time keep their place), one line per meal; when there
 * are more lines than slots, the extra ones are left out. Ticked lines are eaten, so they plan
 * nothing new: one already merged with a meal keeps that meal (its foods were logged by the tick),
 * and one ticked before that was logged in Ledger's diary. With no line still to eat, only meals that came from
 * Ledger go; a day type's meals stay.
 */
export function planFoodPlan(
  lines: FoodPlanLine[],
  existing: PlanMealRow[],
  slotKeys: string[],
  /** Slots with planned foods already eaten: a line there keeps its slot (its eaten foods are in it). */
  lockedSlots: string[] = [],
): FoodPlanChanges {
  const fromLedger = existing.filter((r) => r.ledger_line_id);
  const rowOf = (l: FoodPlanLine) => fromLedger.find((r) => r.ledger_line_id === l.id);
  // Lines that stay where they are: ticked ones already merged with a meal here (Ledger shows them
  // as that meal, so it keeps its name, time and link), and ones whose meal is partly eaten.
  const stay = lines.filter((l) => {
    const was = rowOf(l);
    return !!was && (l.done || lockedSlots.includes(was.meal));
  });
  const taken = new Set(stay.map((l) => rowOf(l)!.meal));
  const free = slotKeys.filter((k) => !taken.has(k));
  const open = lines
    .map((l, i) => ({ l, i, m: clockMinutes(l.time) }))
    .filter((x) => !x.l.done && !stay.includes(x.l))
    .sort((a, b) => (a.m != null && b.m != null ? a.m - b.m : a.i - b.i))
    .map((x) => x.l)
    .slice(0, free.length);
  // Named by where the line is in Ledger's Food Plan: Meal 1, Meal 2… (ticked lines count too).
  const nameOf = (line: FoodPlanLine) => planMealName(lines.indexOf(line));
  const meals = [
    ...stay.map((line) => {
      const was = rowOf(line)!;
      // A ticked line plans nothing new, even if its words changed; an edited one is read again.
      return { meal: was.meal, line, keepFrom: line.done || was.line_text === line.text ? was.meal : null, name: nameOf(line) };
    }),
    ...open.map((line, n) => {
      const was = rowOf(line);
      return { meal: free[n], line, keepFrom: was && was.line_text === line.text ? was.meal : null, name: nameOf(line) };
    }),
  ];
  const unchanged =
    meals.length === fromLedger.length &&
    meals.every((m) => {
      const was = fromLedger.find((r) => r.meal === m.meal);
      // A line without a time keeps the time read from its words.
      return (
        m.keepFrom === m.meal &&
        !!was &&
        was.ledger_line_id === m.line.id &&
        was.name === m.name &&
        was.minutes === clockMinutes(m.line.time)
      );
    });
  // Only a change to Ledger's lines touches the day's other planned foods, so foods you add in
  // aCcountable afterwards stay until the plan in Ledger changes.
  return { unchanged, meals, replaceAll: open.length > 0 };
}

/** A Food Plan meal's name: its place in Ledger's list. */
export const planMealName = (index: number) => `Meal ${index + 1}`;

/** The slots a food plan fills: the person's meals in order, then the remaining keys. */
export function foodPlanSlots(configured: string[]): string[] {
  const all = ['breakfast', 'lunch', 'dinner', 'snack', 'meal5', 'meal6'];
  return [...configured.filter((k) => all.includes(k)), ...all.filter((k) => !configured.includes(k))];
}

export interface PlannedFood {
  name: string;
  grams: number;
  unit_name: string | null;
  unit_g: number | null;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
}

export interface ReadLine {
  id: string;
  name: string;
  time: string | null;
  foods: PlannedFood[];
}

/** The meal a line names ("08:30 Breakfast: eggs" → "Breakfast"), or "" if it doesn't. */
export function lineHead(text: string): string {
  const head = text.replace(/^\s*\d{1,2}[:.]\d{2}\s*(-\s*)?/, '').split(/[:\-–·,]/)[0].trim();
  return head.length <= 40 ? head : '';
}

/** The AI's reading of one line, made safe to store; null if it doesn't match a line sent. */
export function normalizeReadLine(raw: Record<string, unknown>, lines: FoodPlanLine[]): ReadLine | null {
  const line = lines.find((l) => l.id === raw.id);
  if (!line) return null;
  const clean = (t: unknown, max: number) => (typeof t === 'string' ? t.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const name = clean(raw.name, 60) || lineHead(line.text) || 'Meal';
  const minutes = clockMinutes(line.time) ?? clockMinutes(raw.time);
  const foods: PlannedFood[] = [];
  for (const f of Array.isArray(raw.foods) ? (raw.foods as Record<string, unknown>[]) : []) {
    const fname = clean(f?.name, 200);
    const grams = r1(clampNum(f?.grams, 5000));
    if (!fname || grams <= 0) continue;
    const unitG = r1(clampNum(f?.unit_g, 5000));
    const unitName = clean(f?.unit_name, 40);
    foods.push({
      name: fname,
      grams,
      unit_name: unitName && unitG > 0 ? unitName : null,
      unit_g: unitName && unitG > 0 ? unitG : null,
      kcal_100g: r1(clampNum(f?.kcal_100g, 950)),
      protein_100g: r1(clampNum(f?.protein_100g, 100)),
      carbs_100g: r1(clampNum(f?.carbs_100g, 100)),
      fat_100g: r1(clampNum(f?.fat_100g, 100)),
    });
    if (foods.length >= 20) break;
  }
  const time = minutes == null ? null : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return { id: line.id, name, time, foods };
}
