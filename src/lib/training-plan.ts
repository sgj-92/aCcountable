/** Training plans and the AI coach: reading and changing them in Supabase. */
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { TrainingSession } from './api';
import { supabase } from './supabase';
import { matchLogged, type PlanSession, type TrainingPlan } from './training-plan-logic';

export interface CoachChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  changes: { kind: string; text: string }[];
  /** Changes the coach suggests to your plan, waiting for you to apply them (or answered). */
  proposal?: CoachProposal | null;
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
  const res = await supabase.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'active').maybeSingle();
  if (res.error) return null;
  return (res.data as TrainingPlan | null) ?? null;
}

/** The plan you're still talking through with the coach (not started), or null. */
export async function getDraftPlan(): Promise<TrainingPlan | null> {
  const res = await supabase.from('training_plans').select('id,name,goal,summary,start_date,weeks,phases').eq('status', 'draft').maybeSingle();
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

export async function listCoachChat(): Promise<CoachChatMessage[]> {
  const res = await supabase.from('coach_chat').select('id,role,content,changes,proposal,created_at').order('created_at', { ascending: true }).limit(200);
  if (res.error) throw new Error(res.error.message);
  return res.data as CoachChatMessage[];
}

/** The coach's latest reply (for the Plan tab's coach box), or null. */
export async function latestCoachMessage(): Promise<CoachChatMessage | null> {
  const res = await supabase
    .from('coach_chat')
    .select('id,role,content,changes,proposal,created_at')
    .eq('role', 'assistant')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return res.error ? null : ((res.data as CoachChatMessage | null) ?? null);
}

export async function clearCoachChat(): Promise<void> {
  const res = await supabase.from('coach_chat').delete().gte('created_at', '1970-01-01');
  if (res.error) throw new Error(res.error.message);
}

async function invokeCoach<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('training-coach', { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const b = await error.context.json().catch(() => null);
      throw new Error(b?.error ?? 'The coach couldn’t reply. Try again.');
    }
    throw new Error('The coach couldn’t be reached. Check your connection and try again.');
  }
  return data as T;
}

/** Sends a message to the coach; resolves with its reply (it may have drafted or changed your plan). */
export const askCoach = (message: string, today: string) =>
  invokeCoach<{ reply: CoachChatMessage; changes: CoachChatMessage['changes'] }>({ message, today });

/** Starts the draft: it becomes your plan (the coach's note about it comes back). */
export const startDraftPlan = (today: string) => invokeCoach<{ reply: CoachChatMessage }>({ action: 'start', today });

/** Throws the draft away. */
export const discardDraftPlan = (today: string) => invokeCoach<{ reply: CoachChatMessage | null }>({ action: 'discard', today });

/** Applies the changes the coach suggested on one of its replies; its note about it comes back. */
export const applyProposal = (id: string, today: string) =>
  invokeCoach<{ reply: CoachChatMessage; proposal: CoachProposal }>({ action: 'apply', id, today });

/** Turns down a suggestion (nothing changes); the coach asks what would suit better. */
export const declineProposal = (id: string, today: string) =>
  invokeCoach<{ reply: CoachChatMessage; proposal: CoachProposal }>({ action: 'decline', id, today });
