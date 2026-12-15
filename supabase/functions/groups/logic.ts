// Pure parts of groups: codes, names, and putting a group's day together from the rows read.

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const MAX_MEMBERS = 50;
export const MAX_GROUPS = 10;

/** An 8-character group code, e.g. "K7QM3XPA" (31^8 possibilities). */
export function newGroupCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Codes are typed or pasted: ignore case, spaces and dashes. */
export function cleanGroupCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const c = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{8}$/.test(c) ? c : null;
}

export function groupName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const n = input.trim().replace(/\s+/g, ' ');
  return n.length >= 1 && n.length <= 60 ? n : null;
}

export const isoDate = (input: unknown): string | null =>
  typeof input === 'string' && ISO.test(input) && !Number.isNaN(Date.parse(input)) ? input : null;

export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

type Dated = { user_id: string; date: string };

export interface BoardRows {
  date: string;
  me: string;
  members: { user_id: string; role: string; visible_from: string | null; joined_at: string }[];
  profiles: { id: string; display_name: string | null; meal_slots: unknown }[];
  targets: (Dated & { kcal: number; protein_g: number })[];
  food: (Dated & {
    name: string;
    meal: string;
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    serving: string | null;
    grams: number | null;
    eaten_at: number | null;
    group_id: string | null;
    group_name: string | null;
    position: number | null;
    created_at: string;
  })[];
  sessions: (Dated & {
    activity: string;
    whoop_activity: string | null;
    duration_min: number;
    actual_duration_min: number | null;
    actual_kcal: number | null;
    start_time: string | null;
  })[];
  planned: (Dated & { title: string; activity: string; duration_min: number; status: string })[];
  steps: (Dated & { steps: number })[];
  weighIns: (Dated & { weight_kg: number })[];
  closed: Dated[];
  diary: Dated[];
  notes: (Dated & { body: string })[];
  cheers: { from_id: string; to_id: string }[];
}

/** Each member's day as the group sees it: only what they share (from their share date on). */
export function buildBoard(r: BoardRows) {
  const weekFrom = addDays(r.date, -6);
  const order = [...r.members].sort((a, b) =>
    a.user_id === r.me ? -1 : b.user_id === r.me ? 1 : a.joined_at.localeCompare(b.joined_at),
  );
  return order.map((m) => {
    const id = m.user_id;
    const from = m.visible_from;
    const shown = <T extends Dated>(rows: T[]) => rows.filter((x) => x.user_id === id && (!from || x.date >= from));
    const today = <T extends Dated>(rows: T[]) => shown(rows).filter((x) => x.date === r.date);
    const profile = r.profiles.find((p) => p.id === id);
    const target = today(r.targets)[0];
    const food = shown(r.food);
    const strip = <T extends Dated>(x: T) => {
      const { user_id: _u, ...rest } = x;
      return rest;
    };
    return {
      id,
      name: profile?.display_name ?? null,
      you: id === r.me,
      role: m.role,
      visibleFrom: from,
      /** Nothing shown for this date: it's before they share from. */
      hidden: !!from && r.date < from,
      mealSlots: profile?.meal_slots ?? null,
      target: target ? { kcal: Number(target.kcal), protein_g: Number(target.protein_g) } : null,
      food: food
        .filter((f) => f.date === r.date)
        .map(({ user_id: _u, date: _d, ...f }) => ({
          ...f,
          kcal: Number(f.kcal),
          protein_g: Number(f.protein_g),
          carbs_g: Number(f.carbs_g),
          fat_g: Number(f.fat_g),
        })),
      loggedDays: [...new Set(food.filter((f) => f.date >= weekFrom).map((f) => f.date))].sort(),
      note: today(r.notes)[0]?.body ?? null,
      closed: today(r.closed).length > 0,
      closedDays: shown(r.closed).map((c) => c.date).sort(),
      diaryOnly: today(r.diary).length > 0,
      sessions: shown(r.sessions).filter((s) => s.date >= weekFrom).map(strip),
      planned: today(r.planned).map(strip),
      steps: shown(r.steps)
        .filter((s) => s.date >= weekFrom)
        .map((s) => ({ date: s.date, steps: Number(s.steps) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      weighIns: shown(r.weighIns)
        .map((w) => ({ date: w.date, weight_kg: Number(w.weight_kg) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      cheers: {
        count: r.cheers.filter((c) => c.to_id === id).length,
        mine: r.cheers.some((c) => c.to_id === id && c.from_id === r.me),
      },
    };
  });
}
