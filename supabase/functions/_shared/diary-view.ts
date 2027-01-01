// One person's diary for a date range, as the app's week view needs it: shared by coach access
// and groups. The caller has already checked the viewer may see it, and passes the date it's
// shared from (nothing earlier comes back).
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Range {
  from: string;
  to: string;
}

export async function diaryView(db: SupabaseClient, ownerId: string, range: Range, visibleFrom: string | null, planDate: string) {
  const weighBack = new Date(Date.parse(range.to) - 120 * 86_400_000).toISOString().slice(0, 10);
  const weighFrom = visibleFrom && visibleFrom > weighBack ? visibleFrom : weighBack;
  const whoopFrom = visibleFrom ?? '0001-01-01';
  const planShown = !visibleFrom || planDate >= visibleFrom;
  const [profile, sessions, food, weighIns, whoop, diary, dayTypes, assignments, plan, closed, notes, checkins] = await Promise.all([
    db.from('profiles').select('*').eq('id', ownerId).single(),
    db.from('training_sessions').select('*').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to).order('date').order('created_at'),
    db.from('food_entries').select('*').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to).order('created_at'),
    db.from('weigh_ins').select('id,date,weight_kg,official').eq('user_id', ownerId).gte('date', weighFrom).order('date'),
    db.from('whoop_workouts').select('started_at,date,activity_name,activity,duration_min,kcal').eq('user_id', ownerId).gte('date', whoopFrom).order('started_at', { ascending: false }).limit(400),
    db.from('diary_days').select('date').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to),
    db.from('day_types').select('id,name,position,kcal,protein_g,carbs_g,fat_g,sessions,meals,notes').eq('user_id', ownerId).order('position'),
    db.from('day_assignments').select('*').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to),
    planShown
      ? db.from('plan_items').select('*').eq('user_id', ownerId).eq('date', planDate).order('position')
      : Promise.resolve({ data: [] }),
    db.from('closed_days').select('date').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to),
    db.from('day_notes').select('date,body').eq('user_id', ownerId).gte('date', range.from).lte('date', range.to),
    db
      .from('day_checkins')
      .select('date,eating,eating_note,rest,training_note,updated_at')
      .eq('user_id', ownerId)
      .gte('date', range.from)
      .lte('date', range.to),
  ]);
  if (profile.error) return { error: profile.error.message };
  return {
    data: {
      visibleFrom,
      profile: profile.data,
      sessions: sessions.data ?? [],
      food: food.data ?? [],
      weighIns: weighIns.data ?? [],
      whoop: whoop.data ?? [],
      diaryDays: (diary.data ?? []).map((d) => d.date),
      closedDays: (closed.data ?? []).map((d) => d.date),
      dayNotes: notes.data ?? [],
      // Empty until the simple-check-in migration is applied.
      checkins: checkins.data ?? [],
      dayTypes: dayTypes.data ?? [],
      assignments: assignments.data ?? [],
      plan: plan.data ?? [],
    },
  };
}

/** Sends a push notification to each of a person's phones; forgets phones Expo says are gone. */
/**
 * The sender as the recipient named them (their nickname for them, in place of the sender's
 * own name or email), when they've named them.
 */
async function withRecipientsName<M extends { title: string; body: string; data: Record<string, unknown> }>(
  db: SupabaseClient,
  userId: string,
  message: M,
): Promise<M> {
  const { other, name } = message.data;
  if (typeof other !== 'string' || typeof name !== 'string' || !name) return message;
  const nick = await db.from('nicknames').select('name').eq('owner_id', userId).eq('person_id', other).maybeSingle();
  const n = (nick.data?.name as string | undefined)?.trim();
  if (!n || n === name) return message;
  const swap = (s: string) => s.split(name).join(n);
  return { ...message, title: swap(message.title), body: swap(message.body), data: { ...message.data, name: n } };
}

export async function pushTo(
  db: SupabaseClient,
  userId: string,
  message: { title: string; body: string; channelId?: string; data: Record<string, unknown> },
): Promise<number> {
  const tokens = await db.from('push_tokens').select('token').eq('user_id', userId);
  const list = (tokens.data ?? []).map((t) => t.token as string);
  if (!list.length) return 0;
  message = await withRecipientsName(db, userId, message);
  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(
      list.map((t) => ({
        to: t,
        title: message.title,
        body: message.body.slice(0, 180),
        sound: 'default',
        channelId: message.channelId ?? 'messages',
        data: message.data,
      })),
    ),
  }).catch((e) => {
    console.error('push failed', e instanceof Error ? e.message : e);
    return null;
  });
  const tickets = res && res.ok ? ((await res.json()) as { data?: { status: string; details?: { error?: string } }[] }).data ?? [] : [];
  const gone = list.filter((_, i) => tickets[i]?.details?.error === 'DeviceNotRegistered');
  if (gone.length) await db.from('push_tokens').delete().in('token', gone);
  return list.length - gone.length;
}
