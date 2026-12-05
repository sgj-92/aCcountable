/**
 * Messages between a person and their coach, optionally about something in the diary.
 * The database only lets the two people in a thread read or send, while the coach link exists
 * (see migration 20261202000000_coach_messages).
 */
import { supabase } from './supabase';

export type Role = 'coach' | 'client';

/** What a message is about, shown above it: "About Thu 4 Dec · Meal 2 · Oat milk latte". */
export interface MessageContext {
  type: 'day' | 'meal' | 'food' | 'session' | 'weight';
  date: string;
  label: string;
}

export interface CoachMessage {
  id: string;
  owner_id: string;
  coach_id: string;
  sender: Role;
  body: string;
  context: MessageContext | null;
  created_at: string;
  read_at: string | null;
}

/** A thread: the person whose diary it is, and their coach. */
export interface Thread {
  ownerId: string;
  coachId: string;
}

const COLUMNS = 'id,owner_id,coach_id,sender,body,context,created_at,read_at';

export async function listThread(t: Thread): Promise<CoachMessage[]> {
  const res = await supabase
    .from('coach_messages')
    .select(COLUMNS)
    .eq('owner_id', t.ownerId)
    .eq('coach_id', t.coachId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (res.error) throw new Error(res.error.message);
  return (res.data as CoachMessage[]).reverse();
}

export async function sendMessage(t: Thread, sender: Role, body: string, context: MessageContext | null): Promise<CoachMessage> {
  const res = await supabase
    .from('coach_messages')
    .insert({ owner_id: t.ownerId, coach_id: t.coachId, sender, body: body.trim().slice(0, 2000), context })
    .select(COLUMNS)
    .single();
  if (res.error) throw new Error(res.error.message);
  return res.data as CoachMessage;
}

/** Marks what the other side sent as read. */
export async function markThreadRead(t: Thread, me: Role): Promise<void> {
  await supabase
    .from('coach_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('owner_id', t.ownerId)
    .eq('coach_id', t.coachId)
    .neq('sender', me)
    .is('read_at', null);
}

/** Unread messages to you, per thread ("ownerId|coachId" → count), with the latest of each. */
export async function unreadForMe(userId: string): Promise<Map<string, { count: number; latest: CoachMessage }>> {
  const res = await supabase.from('coach_messages').select(COLUMNS).is('read_at', null).order('created_at');
  const out = new Map<string, { count: number; latest: CoachMessage }>();
  for (const m of (res.data ?? []) as CoachMessage[]) {
    const mine = (m.sender === 'coach' && m.owner_id === userId) || (m.sender === 'client' && m.coach_id === userId);
    if (!mine) continue;
    const key = `${m.owner_id}|${m.coach_id}`;
    const prev = out.get(key);
    out.set(key, { count: (prev?.count ?? 0) + 1, latest: m });
  }
  return out;
}

/** The latest message in each of your threads as the person being coached. */
export async function latestFromCoaches(userId: string): Promise<CoachMessage[]> {
  const res = await supabase
    .from('coach_messages')
    .select(COLUMNS)
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  const seen = new Set<string>();
  return ((res.data ?? []) as CoachMessage[]).filter((m) => (seen.has(m.coach_id) ? false : (seen.add(m.coach_id), true)));
}

/** New messages in a thread as they arrive. Returns a function that stops listening. */
export function onNewMessage(t: Thread, cb: (m: CoachMessage) => void): () => void {
  const channel = supabase
    .channel(`coach-thread-${t.ownerId}-${t.coachId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'coach_messages', filter: `owner_id=eq.${t.ownerId}` },
      (payload) => {
        const m = payload.new as CoachMessage;
        if (m.coach_id === t.coachId) cb(m);
      },
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/** "About Thu 4 Dec · Meal 2 · Oat milk latte (125 kcal)" */
export function contextLabel(c: MessageContext, formatDay: (d: string) => string): string {
  return c.type === 'day' ? `About ${formatDay(c.date)}` : `About ${formatDay(c.date)} · ${c.label}`;
}
