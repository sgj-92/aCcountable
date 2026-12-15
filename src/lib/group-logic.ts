/** Pure parts of the group screen: what each member's card and the group's feed say. */
import { addDays } from './dates';
import type { MealSlot } from './meals';
import type { Board, BoardMember, BoardSession } from './groups';
import { sessionLabel } from './targets';

/** "Sam Jones" → "SJ"; "sam" → "S". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

/** The same colour for a person every time. */
export function pickColor(id: string, palette: readonly string[]): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

export const displayName = (m: Pick<BoardMember, 'name' | 'you'>) => (m.you ? 'You' : m.name?.trim() || 'Someone');

export type MemberStatus = 'hidden' | 'closed' | 'diary' | 'logging' | 'empty';

export function memberStatus(m: BoardMember): MemberStatus {
  if (m.hidden) return 'hidden';
  if (m.closed) return 'closed';
  if (m.diaryOnly) return 'diary';
  return m.food.length || m.note ? 'logging' : 'empty';
}

export const STATUS_LABEL: Record<MemberStatus, string> = {
  hidden: 'Not shared',
  closed: 'Day closed',
  diary: 'Diary only',
  logging: 'Logging',
  empty: 'Nothing yet',
};

export interface MealLine {
  key: string;
  label: string;
  kcal: number;
  /** The foods, a group of foods shown once by its name. */
  names: string[];
}

/** The day's meals in the member's own order, each with its foods. */
export function mealLines(m: BoardMember, slots: MealSlot[]): MealLine[] {
  const lines: MealLine[] = [];
  const order = new Map(slots.map((s, i) => [s.key as string, i]));
  for (const f of m.food) {
    let line = lines.find((l) => l.key === f.meal);
    if (!line) {
      line = { key: f.meal, label: slots.find((s) => s.key === f.meal)?.label ?? f.meal, kcal: 0, names: [] };
      lines.push(line);
    }
    line.kcal += f.kcal;
    const name = f.group_name?.trim() || f.name;
    if (!line.names.includes(name)) line.names.push(name);
  }
  return lines.sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99));
}

export function eatenTotals(m: BoardMember) {
  return m.food.reduce(
    (t, f) => ({ kcal: t.kcal + f.kcal, protein: t.protein + f.protein_g, carbs: t.carbs + f.carbs_g, fat: t.fat + f.fat_g }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

export const sessionTitle = (s: Pick<BoardSession, 'activity' | 'whoop_activity'>) => sessionLabel(s);
export const sessionMinutes = (s: BoardSession) => s.actual_duration_min ?? s.duration_min;

/** Seven days to `date`, each with its steps (0 when none were saved). */
export function stepsWeek(m: BoardMember, date: string): { date: string; steps: number }[] {
  const by = new Map(m.steps.map((s) => [s.date, s.steps]));
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(date, i - 6);
    return { date: d, steps: by.get(d) ?? 0 };
  });
}

export interface WeightSummary {
  latest: { date: string; kg: number };
  /** Change since the first weigh-in shown (kg), and its date. Null with only one. */
  change: { kg: number; since: string } | null;
  points: { date: string; kg: number }[];
}

export function weightSummary(m: BoardMember): WeightSummary | null {
  const pts = m.weighIns.map((w) => ({ date: w.date, kg: w.weight_kg }));
  if (!pts.length) return null;
  const latest = pts[pts.length - 1];
  const first = pts[0];
  return {
    latest,
    change: pts.length > 1 ? { kg: Math.round((latest.kg - first.kg) * 10) / 10, since: first.date } : null,
    points: pts,
  };
}

/** "−1.2 kg", "+0.4 kg", "±0 kg". */
export function signedKg(kg: number): string {
  const v = Math.round(kg * 10) / 10;
  if (v === 0) return '±0 kg';
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} kg`;
}

export interface GroupSummary {
  members: number;
  /** Members sharing this date. */
  sharing: number;
  logged: number;
  trained: number;
  /** Total steps that day, and how many members have steps. */
  steps: number;
  withSteps: number;
}

export function groupSummary(board: Board): GroupSummary {
  const shown = board.members.filter((m) => !m.hidden);
  const stepsOn = shown.map((m) => m.steps.find((s) => s.date === board.date)?.steps ?? 0);
  return {
    members: board.members.length,
    sharing: shown.length,
    logged: shown.filter((m) => m.food.length > 0 || !!m.note).length,
    trained: shown.filter((m) => m.sessions.some((s) => s.date === board.date)).length,
    steps: stepsOn.reduce((a, b) => a + b, 0),
    withSteps: stepsOn.filter((s) => s > 0).length,
  };
}

export type FeedEvent =
  | { kind: 'training'; date: string; memberId: string; title: string; minutes: number; time: string | null }
  | { kind: 'weigh-in'; date: string; memberId: string; kg: number; change: number | null }
  | { kind: 'closed'; date: string; memberId: string };

/** The week to `date` across the group, newest first: training, weigh-ins and closed days. */
export function groupFeed(board: Board, limit = 25): FeedEvent[] {
  const from = addDays(board.date, -6);
  const out: FeedEvent[] = [];
  for (const m of board.members) {
    for (const s of m.sessions) {
      out.push({ kind: 'training', date: s.date, memberId: m.id, title: sessionTitle(s), minutes: sessionMinutes(s), time: s.start_time ?? null });
    }
    m.weighIns.forEach((w, i) => {
      if (w.date < from) return;
      const prev = m.weighIns[i - 1];
      out.push({ kind: 'weigh-in', date: w.date, memberId: m.id, kg: w.weight_kg, change: prev ? Math.round((w.weight_kg - prev.weight_kg) * 10) / 10 : null });
    });
    for (const d of m.closedDays) if (d >= from) out.push({ kind: 'closed', date: d, memberId: m.id });
  }
  const rank = { 'weigh-in': 0, training: 1, closed: 2 } as const;
  return out
    .sort((a, b) => b.date.localeCompare(a.date) || rank[a.kind] - rank[b.kind] || ((a.kind === 'training' && b.kind === 'training' ? (b.time ?? '').localeCompare(a.time ?? '') : 0)))
    .slice(0, limit);
}
