/** Training plans and the AI coach: reading and changing them in Supabase. */
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { TrainingSession } from './api';
import { supabase } from './supabase';
import { matchLogged, type PlanSession, type TrainingPlan } from './training-plan-logic';
import type { CoachWorkout } from './workouts';

export interface CoachChatMessage {
  id: string;
  /** The conversation it's in. */
  thread_id?: string | null;
  role: 'user' | 'assistant';
  /** A reply still being worked out ('thinking'), or one that failed (its content says why). */
  status?: 'thinking' | 'done' | 'failed';
  content: string;
  changes: { kind: string; text: string }[];
  /** Changes the coach suggests to your plan, waiting for you to apply them (or answered). */
  proposal?: CoachProposal | null;
  /** A workout the coach suggests for your training log (added from the reply). */
  workout?: CoachWorkout | null;
  created_at: string;
}

export interface CoachProposal {
  status: 'pending' | 'applied' | 'declined' | 'replaced';
  changes: { kind: string; text: string }[];
}

const SESSION_COLUMNS = 'id,plan_id,date,position,activity,title,duration_min,intensity,focus,exercises,done_exercises,status,session_id,note';

function normalise(s: PlanSession): PlanSession {
  return { ...s, exercises: s.exercises ?? [], done_exercises: s.done_exercises ?? [], duration_min: Number(s.duration_min) };
}

/** The plan you're following, or null (also if the tables aren't there yet). */
export async function getActivePlan(): Promise<TrainingPlan | null> {
  const res = await supabase.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases,thread_id').eq('status', 'active').maybeSingle();
  if (res.error) return null;
  return (res.data as TrainingPlan | null) ?? null;
}

/** The plan you're still talking through with the coach (not started), or null. */
export async function getDraftPlan(): Promise<TrainingPlan | null> {
  const res = await supabase.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases,thread_id').eq('status', 'draft').maybeSingle();
  if (res.error) return null;
  return (res.data as TrainingPlan | null) ?? null;
}

export async function listPlanSessions(planId: string, from?: string, to?: string): Promise<PlanSession[]> {
  let q = supabase.from('plan_sessions').select(SESSION_COLUMNS).eq('plan_id', planId);
  if (from) q = q.gte('date', from);
  if (to) q = q.lte('date', to);
  const res = await q.order('date').order('position');
  if (res.error) throw new Error(res.error.message);
  return (res.data as PlanSession[]).map(normalise);
}

export async function getPlanSession(id: string): Promise<PlanSession> {
  const res = await supabase.from('plan_sessions').select(SESSION_COLUMNS).eq('id', id).single();
  if (res.error) throw new Error(res.error.message);
  return normalise(res.data as PlanSession);
}

export async function updatePlanSession(
  id: string,
  patch: Partial<Pick<PlanSession, 'status' | 'done_exercises' | 'note' | 'session_id' | 'date'>>,
): Promise<void> {
  const res = await supabase.from('plan_sessions').update(patch).eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** Done: logs it as training (so your targets count it) and links it, unless it's linked already. */
export async function completePlanSession(s: PlanSession): Promise<void> {
  let sessionId = s.session_id;
  if (!sessionId) {
    const res = await supabase
      .from('training_sessions')
      .insert({ date: s.date, activity: s.activity, duration_min: s.duration_min, intensity: s.intensity, notes: s.title.slice(0, 200) })
      .select('id')
      .single();
    if (res.error) throw new Error(res.error.message);
    sessionId = (res.data as { id: string }).id;
  }
  await updatePlanSession(s.id, { status: 'done', session_id: sessionId });
}

/**
 * Marks planned sessions done where logged training (by hand, Health or WHOOP) did them.
 * Returns how many changed.
 */
export async function syncPlanWithLogged(sessions: PlanSession[], logged: TrainingSession[], today: string): Promise<number> {
  const matches = matchLogged(sessions, logged, today);
  for (const m of matches) await updatePlanSession(m.planId, { status: 'done', session_id: m.sessionId });
  return matches.length;
}

const CHAT_COLUMNS = 'id,thread_id,role,content,changes,proposal,workout,status,created_at';

/** One conversation with the coach. */
export interface CoachThread {
  id: string;
  title: string;
  archived_at: string | null;
  updated_at: string;
}

/** Your conversations, latest first (archived ones too); [] before they exist. */
export async function listCoachThreads(): Promise<CoachThread[]> {
  const res = await supabase.from('coach_threads').select('id,title,archived_at,updated_at').order('updated_at', { ascending: false }).limit(200);
  if (res.error) return [];
  return res.data as CoachThread[];
}

/** Your latest conversation that isn't archived, or null. */
export async function latestCoachThread(): Promise<CoachThread | null> {
  const res = await supabase
    .from('coach_threads')
    .select('id,title,archived_at,updated_at')
    .is('archived_at', null)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return res.error ? null : ((res.data as CoachThread | null) ?? null);
}

export async function getCoachThread(id: string): Promise<CoachThread | null> {
  const res = await supabase.from('coach_threads').select('id,title,archived_at,updated_at').eq('id', id).maybeSingle();
  return res.error ? null : ((res.data as CoachThread | null) ?? null);
}

/** Archives a conversation (it leaves the list; writing in it brings it back), or brings it back. */
export async function archiveCoachThread(id: string, archived = true): Promise<void> {
  const res = await supabase.from('coach_threads').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

export async function renameCoachThread(id: string, title: string): Promise<void> {
  const t = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!t) return;
  const res = await supabase.from('coach_threads').update({ title: t }).eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** Deletes a conversation and its messages. Your plan stays as it is. */
export async function deleteCoachThread(id: string): Promise<void> {
  const res = await supabase.from('coach_threads').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** A conversation's messages, oldest first (the latest 200). */
export async function listCoachChat(threadId: string): Promise<CoachChatMessage[]> {
  const res = await supabase
    .from('coach_chat')
    .select(CHAT_COLUMNS)
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (res.error) throw new Error(res.error.message);
  return (res.data as CoachChatMessage[]).reverse();
}

/** The coach's latest reply (for the Plan tab's coach box), or null. */
export async function latestCoachMessage(): Promise<CoachChatMessage | null> {
  const res = await supabase
    .from('coach_chat')
    .select(CHAT_COLUMNS)
    .eq('role', 'assistant')
    .eq('status', 'done')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return res.error ? null : ((res.data as CoachChatMessage | null) ?? null);
}

/**
 * Waits for a reply the coach is still working out, checking every couple of seconds, and
 * resolves with it once done or failed. Gives up (as failed) after `maxMs`.
 */
export async function waitForReply(id: string, opts: { maxMs?: number; isCancelled?: () => boolean } = {}): Promise<CoachChatMessage | null> {
  const until = Date.now() + (opts.maxMs ?? 4 * 60_000);
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2000));
    if (opts.isCancelled?.()) return null;
    const res = await supabase.from('coach_chat').select(CHAT_COLUMNS).eq('id', id).maybeSingle();
    if (res.error) continue;
    const row = res.data as CoachChatMessage | null;
    // Gone: it was tried again or the chat deleted.
    if (!row) return null;
    if (row.status !== 'thinking') return row;
  }
  return null;
}

async function invokeCoach<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('training-coach', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      const b = await res.json().catch(() => null);
      if (b?.error) throw new Error(b.error);
      throw new Error(
        res.status === 504 || res.status === 546
          ? 'The coach took too long and was stopped. Try again, or ask for a bit less at once.'
          : `The coach couldn’t reply (error ${res.status}). Try again.`,
      );
    }
    throw new Error('The coach couldn’t be reached. Check your connection and try again.');
  }
  return data as T;
}

/**
 * Sends a message to the coach, in a conversation (none: starts one). Resolves with the
 * conversation and the reply, usually still being worked out (status 'thinking': see waitForReply).
 */
export const askCoach = (message: string, today: string, threadId?: string | null) =>
  invokeCoach<{ threadId: string; reply: CoachChatMessage }>({ message, today, ...(threadId ? { threadId } : {}) });

/** Tries a failed reply again; resolves with the new reply (usually still being worked out). */
export const retryReply = (id: string, today: string) => invokeCoach<{ threadId: string; reply: CoachChatMessage }>({ action: 'retry', id, today });

/** Starts the draft: it becomes your plan (the coach's note about it comes back, in the conversation given or your latest). */
export const startDraftPlan = (today: string, threadId?: string | null) =>
  invokeCoach<{ reply: CoachChatMessage }>({ action: 'start', today, ...(threadId ? { threadId } : {}) });

/** Throws the draft away. */
export const discardDraftPlan = (today: string, threadId?: string | null) =>
  invokeCoach<{ reply: CoachChatMessage | null }>({ action: 'discard', today, ...(threadId ? { threadId } : {}) });

/** Applies the changes the coach suggested on one of its replies; its note about it comes back. */
export const applyProposal = (id: string, today: string) =>
  invokeCoach<{ reply: CoachChatMessage; proposal: CoachProposal }>({ action: 'apply', id, today });

/** Turns down a suggestion (nothing changes); the coach asks what would suit better. */
export const declineProposal = (id: string, today: string) =>
  invokeCoach<{ reply: CoachChatMessage; proposal: CoachProposal }>({ action: 'decline', id, today });
