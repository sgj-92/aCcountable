/**
 * The simple version's daily check-in: how eating went, training or a rest day, and a line
 * about each. Saved straight to the table; the people you share with are told through the
 * coach function (once a day). See migration 20261229000000_simple_checkins.
 */
import { call } from './coach';
import { supabase } from './supabase';

export const EATING = { on: 'On plan', mostly: 'Mostly', off: 'Off plan' } as const;
export type Eating = keyof typeof EATING;

export interface DayCheckin {
  date: string;
  eating: Eating | null;
  eating_note: string | null;
  rest: boolean;
  training_note: string | null;
  updated_at: string;
}

const COLUMNS = 'date,eating,eating_note,rest,training_note,updated_at';

export function normaliseCheckin(r: Record<string, unknown>): DayCheckin {
  const eating = r.eating === 'on' || r.eating === 'mostly' || r.eating === 'off' ? r.eating : null;
  return {
    date: String(r.date),
    eating,
    eating_note: typeof r.eating_note === 'string' && r.eating_note ? r.eating_note : null,
    rest: r.rest === true,
    training_note: typeof r.training_note === 'string' && r.training_note ? r.training_note : null,
    updated_at: String(r.updated_at ?? ''),
  };
}

/** Your check-in for a day, or null. */
export async function getCheckin(date: string): Promise<DayCheckin | null> {
  const r = await supabase.from('day_checkins').select(COLUMNS).eq('date', date).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? normaliseCheckin(r.data) : null;
}

export interface CheckinInput {
  eating: Eating | null;
  eatingNote: string;
  rest: boolean;
  trainingNote: string;
}

/** Saves the day's check-in (replacing the last), then tells the people you share with if it's the first today. */
export async function saveCheckin(userId: string, date: string, input: CheckinInput): Promise<{ checkin: DayCheckin; told: number | null }> {
  const r = await supabase
    .from('day_checkins')
    .upsert(
      {
        user_id: userId,
        date,
        eating: input.eating,
        eating_note: input.eatingNote.trim().slice(0, 500) || null,
        rest: input.rest,
        training_note: input.trainingNote.trim().slice(0, 500) || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,date' },
    )
    .select(COLUMNS)
    .single();
  if (r.error) throw new Error(r.error.message);
  // Telling people is a bonus: the check-in is saved either way.
  const told = await call<{ viewers?: number; already?: boolean }>({ action: 'checkin', date })
    .then((x) => (x.already ? null : (x.viewers ?? 0)))
    .catch(() => null);
  return { checkin: normaliseCheckin(r.data), told };
}

/** Whether a check-in says anything at all. */
export const hasContent = (c: DayCheckin | null | undefined) =>
  !!c && (c.eating != null || c.eating_note != null || c.rest || c.training_note != null);
