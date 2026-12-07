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

/**
 * A conversation between you and one other person. Underneath it's up to two threads: one about
 * your diary (you're its owner) and one about theirs (you're its viewer); they read as one.
 */
const COLUMNS = 'id,owner_id,coach_id,sender,body,context,created_at,read_at';
const pair = (me: string, other: string) =>
  `and(owner_id.eq.${me},coach_id.eq.${other}),and(owner_id.eq.${other},coach_id.eq.${me})`;
/** The other person in a message, from your side. */
export const otherIn = (m: CoachMessage, me: string) => (m.owner_id === me ? m.coach_id : m.owner_id);
/** Whether a message was sent by you. */
export const fromMe = (m: CoachMessage, me: string) =>
  (m.sender === 'coach' && m.coach_id === me) || (m.sender === 'client' && m.owner_id === me);

export async function listConversation(me: string, other: string): Promise<CoachMessage[]> {
  const res = await supabase
    .from('coach_messages')
    .select(COLUMNS)
    .or(pair(me, other))
    .order('created_at', { ascending: false })
    .limit(200);
  if (res.error) throw new Error(res.error.message);
  return (res.data as CoachMessage[]).reverse();
}

/**
 * Sends a message. About someone's diary (`about`): in the thread for that diary. Otherwise in
 * whichever thread your connection allows (yours if they can see your diary, else theirs).
 */
export async function sendMessage(
  me: string,
  other: string,
  body: string,
  context: MessageContext | null,
  about?: string,
): Promise<CoachMessage> {
  const asOwner = { owner_id: me, coach_id: other, sender: 'client' as const };
  const asViewer = { owner_id: other, coach_id: me, sender: 'coach' as const };
  const tries = about === other ? [asViewer] : about === me ? [asOwner] : [asOwner, asViewer];
  let last: string | null = null;
  for (const t of tries) {
    const res = await supabase
      .from('coach_messages')
      .insert({ ...t, body: body.trim().slice(0, 2000), context })
      .select(COLUMNS)
      .single();
    if (!res.error) {
      const m = res.data as CoachMessage;
      // Their phone gets a notification (quietly skipped if they haven't turned them on).
      supabase.functions.invoke('coach', { body: { action: 'notify', messageId: m.id } }).catch(() => {});
      return m;
    }
    last = res.error.message;
  }
  throw new Error(last ?? 'Couldn’t send');
}

/** Marks what the other person sent you as read. */
export async function markConversationRead(me: string, other: string): Promise<void> {
  const now = new Date().toISOString();
  await Promise.all([
    supabase.from('coach_messages').update({ read_at: now }).eq('owner_id', me).eq('coach_id', other).eq('sender', 'coach').is('read_at', null),
    supabase.from('coach_messages').update({ read_at: now }).eq('owner_id', other).eq('coach_id', me).eq('sender', 'client').is('read_at', null),
  ]);
}

/** Unread messages to you, per person (their id → count and the latest). */
export async function unreadForMe(me: string): Promise<Map<string, { count: number; latest: CoachMessage }>> {
  const res = await supabase.from('coach_messages').select(COLUMNS).is('read_at', null).order('created_at');
  const out = new Map<string, { count: number; latest: CoachMessage }>();
  for (const m of (res.data ?? []) as CoachMessage[]) {
    if (fromMe(m, me)) continue;
    const key = otherIn(m, me);
    const prev = out.get(key);
    out.set(key, { count: (prev?.count ?? 0) + 1, latest: m });
  }
  return out;
}

/** The latest message in each of your conversations, newest first. */
export async function latestConversations(me: string): Promise<CoachMessage[]> {
  const res = await supabase.from('coach_messages').select(COLUMNS).order('created_at', { ascending: false }).limit(100);
  const seen = new Set<string>();
  return ((res.data ?? []) as CoachMessage[]).filter((m) => {
    const o = otherIn(m, me);
    if (seen.has(o)) return false;
    seen.add(o);
    return true;
  });
}

/** New messages in a conversation as they arrive. Returns a function that stops listening. */
export function onNewMessage(me: string, other: string, cb: (m: CoachMessage) => void): () => void {
  const channel = supabase
    .channel(`conversation-${[me, other].sort().join('-')}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'coach_messages' }, (payload) => {
      const m = payload.new as CoachMessage;
      if (otherIn(m, me) === other && (m.owner_id === me || m.coach_id === me)) cb(m);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/** "About Thu 4 Dec · Meal 2 · Oat milk latte (125 kcal)" */
export function contextLabel(c: MessageContext, formatDay: (d: string) => string): string {
  return c.type === 'day' ? `About ${formatDay(c.date)}` : `About ${formatDay(c.date)} · ${c.label}`;
}
