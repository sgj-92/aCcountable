/**
 * Coach / PT access: invite a coach to see your diary, training and weight (read-only), and,
 * as a coach, load a client's week. Everything goes through the `coach` edge function, which
 * checks the link; see supabase/functions/coach.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { WeekData } from './adaptive';
import { normaliseFood, normaliseProfile, normaliseSession, type FoodEntry, type Profile, type TrainingSession } from './api';
import { addDays, startOfWeek, today } from './dates';
import { normaliseDayType, type DayType } from './day-types';
import { normalisePlanItem, type PlanItem } from './plans';
import { supabase } from './supabase';
import { ratesFromRows, type ActivityRate } from './whoop';

/** Where invite links open: the web app (works on a laptop or phone, no install needed). */
export const COACH_SITE = 'https://accountable-app.expo.app';
export const inviteLink = (code: string) => `${COACH_SITE}/coach-join?code=${code}`;
/** "K7QM-3XPA-WN": easier to read out or type. */
export const prettyCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('coach', { body });
  if (error) {
    let message: string | undefined;
    if (error instanceof FunctionsHttpError) {
      try {
        const b = await error.context.json();
        if (typeof b?.error === 'string') message = b.error;
      } catch {
        // non-JSON body
      }
    }
    if (!message && /not found|404/i.test(error.message)) message = 'Coach access isn’t deployed yet. Try again in a few minutes.';
    throw new Error(message ?? (error.message || 'Something went wrong'));
  }
  return data as T;
}

export type Kind = 'coach' | 'support';

export interface Person {
  id: string;
  name: string | null;
  email: string | null;
  since: string;
  /** A coach / PT, or a supporter (friend, support group). */
  kind?: Kind;
}

/** Someone you're connected with, from both directions. */
export interface Connection {
  id: string;
  name: string | null;
  email: string | null;
  kind: Kind;
  /** They can see your diary. */
  seesYours: boolean;
  /** You can see theirs. */
  youSeeTheirs: boolean;
  since: string;
}

/** Everyone you're connected with, one row per person. */
export function connections(a: CoachAccess): Connection[] {
  const byId = new Map<string, Connection>();
  const add = (p: Person, side: 'seesYours' | 'youSeeTheirs') => {
    const prev = byId.get(p.id);
    byId.set(p.id, {
      id: p.id,
      name: p.name,
      email: p.email,
      // A coach in either direction is shown as your coach.
      kind: prev?.kind === 'coach' || (p.kind ?? 'coach') === 'coach' ? 'coach' : 'support',
      seesYours: prev?.seesYours ?? false,
      youSeeTheirs: prev?.youSeeTheirs ?? false,
      since: prev && prev.since < p.since ? prev.since : p.since,
      [side]: true,
    } as Connection);
  };
  a.coaches.forEach((p) => add(p, 'seesYours'));
  a.clients.forEach((p) => add(p, 'youSeeTheirs'));
  return [...byId.values()].sort((x, y) => (x.name ?? x.email ?? '').localeCompare(y.name ?? y.email ?? ''));
}

export interface CoachAccess {
  /** Coaches who can see your diary. */
  coaches: Person[];
  /** Invites not used yet. */
  invites: { code: string; expiresAt: string }[];
  /** People whose diary you can see. */
  clients: Person[];
}

export const getAccess = () => call<CoachAccess>({ action: 'access' });
/** `mutual`: you'll see each other's diaries; otherwise they see yours. */
export const createInvite = (opts: { mutual: boolean; kind: Kind }) =>
  call<{ code: string; expiresAt: string }>({ action: 'invite', ...opts });
/** Who an invite is from and what it grants (before accepting it). */
export const peekInvite = (code: string) =>
  call<{ name: string | null; email: string | null; mutual: boolean; kind: Kind }>({ action: 'peek', code });
export const removeCoach = (coachId: string) => call({ action: 'revoke', coachId });
export const cancelInvite = (code: string) => call({ action: 'revoke', code });
export const stopCoaching = (ownerId: string) => call({ action: 'leave', ownerId });
export interface Joined {
  ok: true;
  /** Whose diary you now see. */
  ownerId: string;
  name: string | null;
  email: string | null;
}
export const acceptInvite = (code: string) => call<Joined>({ action: 'accept', code });
/** Creates the coach's login from an invite (before they have one). */
export const joinAsCoach = (code: string, email: string, password: string) => call<Joined>({ action: 'join', code, email, password });

/** Your clients, fetched once per app session (for the "Your clients" card). */
let clientsCache: Promise<Person[]> | null = null;
export function myClients(refresh = false): Promise<Person[]> {
  if (refresh || !clientsCache) clientsCache = getAccess().then((a) => a.clients).catch(() => []);
  return clientsCache;
}

interface ViewResponse {
  profile: Profile;
  sessions: TrainingSession[];
  food: FoodEntry[];
  weighIns: { id: string; date: string; weight_kg: number }[];
  whoop: { started_at: string; date: string; activity_name: string; activity: ActivityRate['activity']; duration_min: number; kcal: number }[];
  diaryDays: string[];
  dayTypes: DayType[];
  assignments: { date: string; day_type_id: string; position?: number }[];
  plan: PlanItem[];
}

/** A client's week (same shape as your own, so the numbers match what they see) and the day's plan. */
export async function loadClientWeek(clientId: string, date: string): Promise<{ week: WeekData; plan: PlanItem[] }> {
  const weekStart = startOfWeek(date);
  const weekEnd = addDays(weekStart, 6);
  const windowStart = addDays(today(), -28);
  const from = windowStart < weekStart ? windowStart : weekStart;
  const r = await call<ViewResponse>({ action: 'view', clientId, from, to: weekEnd, planDate: date });
  const rates = ratesFromRows(r.whoop.map((w) => ({ ...w, duration_min: Number(w.duration_min), kcal: Number(w.kcal) })));
  const assignments: Record<string, string[]> = {};
  for (const a of [...r.assignments].sort((x, y) => (x.position ?? 0) - (y.position ?? 0))) {
    (assignments[a.date] ??= []).push(a.day_type_id);
  }
  return {
    week: {
      profile: normaliseProfile(r.profile),
      weekStart,
      sessions: r.sessions.map(normaliseSession),
      food: r.food.map(normaliseFood),
      diaryDays: r.diaryDays,
      dayTypes: r.dayTypes.map(normaliseDayType),
      assignments,
      weighIns: r.weighIns.map((w) => ({ ...w, weight_kg: Number(w.weight_kg) })),
      whoopRates: rates.byActivity,
      whoopNamed: rates.byName,
    },
    plan: r.plan.map(normalisePlanItem),
  };
}

/** Your coaches (fetched once per app session unless refreshed), for names in messages. */
let coachesCache: Promise<Person[]> | null = null;
export function myCoaches(refresh = false): Promise<Person[]> {
  if (refresh || !coachesCache) coachesCache = getAccess().then((a) => a.coaches).catch(() => []);
  return coachesCache;
}
