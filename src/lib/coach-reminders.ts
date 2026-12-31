/**
 * Coach check-in reminders: stored in `coach_reminders` (so they follow you to another phone),
 * scheduled on each of your phones as repeating local notifications. Rescheduled when the app
 * opens and whenever you change one. A reminder for someone who's no longer your client isn't
 * readable any more, so it drops off at the next reschedule.
 */
import { scheduleCoachReminders } from './coach-reminder-schedule';
import { normaliseDays, type CoachReminder, type IsoWeekday } from './coach-reminder-logic';
import type { Person } from './coach';
import { supabase } from './supabase';

interface Row {
  owner_id: string;
  at_time: string;
  days: number[];
  enabled: boolean;
}

const fromRow = (r: Row): CoachReminder => ({ ownerId: r.owner_id, time: r.at_time, days: normaliseDays(r.days), enabled: r.enabled });

export async function listCoachReminders(): Promise<CoachReminder[]> {
  const r = await supabase.from('coach_reminders').select('owner_id,at_time,days,enabled');
  if (r.error) throw new Error(r.error.message);
  return ((r.data ?? []) as Row[]).map(fromRow);
}

export async function getCoachReminder(ownerId: string): Promise<CoachReminder | null> {
  const r = await supabase.from('coach_reminders').select('owner_id,at_time,days,enabled').eq('owner_id', ownerId).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? fromRow(r.data as Row) : null;
}

export async function saveCoachReminder(coachId: string, ownerId: string, time: string, days: IsoWeekday[], enabled: boolean): Promise<void> {
  const r = await supabase
    .from('coach_reminders')
    .upsert({ coach_id: coachId, owner_id: ownerId, at_time: time, days, enabled, updated_at: new Date().toISOString() }, { onConflict: 'coach_id,owner_id' });
  if (r.error) throw new Error(/coach_reminders/.test(r.error.message) ? 'Reminders need the latest update. Try again in a few minutes.' : r.error.message);
}

export async function deleteCoachReminder(ownerId: string): Promise<void> {
  const r = await supabase.from('coach_reminders').delete().eq('owner_id', ownerId);
  if (r.error) throw new Error(r.error.message);
}

/**
 * Schedules this phone's reminders for your clients. `ask`: show the notification permission
 * prompt if it hasn't been answered. Never throws; returns whether notifications are allowed.
 */
export async function syncCoachReminders(clients: Person[], ask = false): Promise<boolean> {
  try {
    const reminders = clients.length ? await listCoachReminders() : [];
    const names = new Map(clients.map((p) => [p.id, p.name || p.email || 'your client']));
    return await scheduleCoachReminders(
      reminders.filter((r) => r.enabled && names.has(r.ownerId)).map((r) => ({ ...r, name: names.get(r.ownerId)! })),
      ask,
    );
  } catch (e) {
    console.warn('Check-in reminders unavailable:', e instanceof Error ? e.message : e);
    return false;
  }
}
