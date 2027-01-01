import AsyncStorage from '@react-native-async-storage/async-storage';
/**
 * Coach / PT access: invite a coach to see your diary, training and weight (read-only), and,
 * as a coach, load a client's week. Everything goes through the `coach` edge function, which
 * checks the link; see supabase/functions/coach.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { normaliseCheckin, type DayCheckin } from './checkins';
import type { WeekData } from './adaptive';
import { normaliseFood, normaliseProfile, normaliseSession, type FoodEntry, type Profile, type TrainingSession } from './api';
import type { ChecklistItem, ChecklistTick, CoachChecklist } from './checklist-logic';
import { addDays, startOfWeek, today } from './dates';
import { normaliseDayType, type DayType } from './day-types';
import { normalisePlanItem, type PlanItem } from './plans';
import { loadNicknames, nicknameOf, withNickname } from './nicknames';
import { supabase } from './supabase';
import { ratesFromRows, type ActivityRate } from './whoop';

/** Where invite links open: the web app (works on a laptop or phone, no install needed). */
export const COACH_SITE = 'https://accountable-app.expo.app';
export const inviteLink = (code: string) => `${COACH_SITE}/coach-join?code=${code}`;
/** Where password-reset emails send people: the website's page for choosing a new password. */
export const RESET_PASSWORD_URL = `${COACH_SITE}/reset-password`;
/** "K7QM-3XPA-WN": easier to read out or type. */
export const prettyCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');

export async function call<T>(body: Record<string, unknown>): Promise<T> {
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
  /** The diary is shared from this date ('YYYY-MM-DD'); null or missing: all of it. */
  visibleFrom?: string | null;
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
  /** They see your diary from this date (null: all of it). */
  sharesFrom: string | null;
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
      sharesFrom: side === 'seesYours' ? (p.visibleFrom ?? null) : (prev?.sharesFrom ?? null),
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
  invites: { code: string; expiresAt: string; visibleFrom?: string | null }[];
  /** People whose diary you can see. */
  clients: Person[];
}

/** Who you're connected with, with your own names for them (see nicknames). */
export async function getAccess(): Promise<CoachAccess> {
  const [a] = await Promise.all([call<CoachAccess>({ action: 'access' }), loadNicknames()]);
  return { ...a, coaches: a.coaches.map(withNickname), clients: a.clients.map(withNickname) };
}
/** `mutual`: you'll see each other's diaries; otherwise they see yours. `from`: they see it from that date (null: all of it). */
export const createInvite = (opts: { mutual: boolean; kind: Kind; from: string | null }) =>
  call<{ code: string; expiresAt: string }>({ action: 'invite', ...opts });
/** Change from when someone who sees your diary can see it (null: all of it). */
export const setShareFrom = (coachId: string, from: string | null) => call({ action: 'share-from', coachId, from });
/** Shares your diary with someone who already shares theirs with you (no invite needed). */
export const shareBack = (clientId: string, from: string | null) => call({ action: 'share-back', clientId, from, kind: 'support' });
/** Who an invite is from and what it grants (before accepting it). */
export const peekInvite = (code: string) =>
  call<{ name: string | null; email: string | null; mutual: boolean; kind: Kind; visibleFrom?: string | null }>({
    action: 'peek',
    code,
  });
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

/** An invite being joined while signing in (confirming an email or resetting a password on the way): picked up once signed in. */
const PENDING_INVITE = 'pending-invite-code';
export const setPendingInviteCode = (code: string) => AsyncStorage.setItem(PENDING_INVITE, code).catch(() => {});
export async function takePendingInviteCode(): Promise<string | null> {
  const code = await AsyncStorage.getItem(PENDING_INVITE).catch(() => null);
  if (code) await AsyncStorage.removeItem(PENDING_INVITE).catch(() => {});
  return code;
}
/** Creates the coach's login from an invite (before they have one). */
export const joinAsCoach = (code: string, email: string, password: string) => call<Joined>({ action: 'join', code, email, password });

/** Your clients, fetched once per app session (for the "Your clients" card). */
let clientsCache: Promise<Person[]> | null = null;
export function myClients(refresh = false): Promise<Person[]> {
  if (refresh || !clientsCache) clientsCache = getAccess().then((a) => a.clients).catch(() => []);
  return clientsCache;
}

/** One person's diary as the coach and groups functions send it. */
export interface ViewResponse {
  /** They share their diary from this date: nothing earlier comes back. */
  visibleFrom?: string | null;
  profile: Profile;
  sessions: TrainingSession[];
  food: FoodEntry[];
  weighIns: { id: string; date: string; weight_kg: number; official?: boolean }[];
  whoop: { started_at: string; date: string; activity_name: string; activity: ActivityRate['activity']; duration_min: number; kcal: number }[];
  diaryDays: string[];
  /** Missing from older versions of the coach function. */
  closedDays?: string[];
  /** Days written out as notes (missing from older versions). */
  dayNotes?: { date: string; body: string }[];
  /** Simple-version check-ins (missing from older versions). */
  checkins?: Record<string, unknown>[];
  dayTypes: DayType[];
  assignments: { date: string; day_type_id: string; position?: number }[];
  plan: PlanItem[];
}

/** The dates to ask for so the week's numbers match the person's own Today (expenditure window included). */
export function viewWindow(date: string): { weekStart: string; from: string; to: string } {
  const weekStart = startOfWeek(date);
  const windowStart = addDays(today(), -28);
  return { weekStart, from: windowStart < weekStart ? windowStart : weekStart, to: addDays(weekStart, 6) };
}

/** Someone else's week (same shape as your own, so the numbers match what they see) and the day's plan. */
export function weekFromView(
  r: ViewResponse,
  weekStart: string,
): { week: WeekData; plan: PlanItem[]; visibleFrom: string | null; checkins: Record<string, DayCheckin> } {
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
      closedDays: r.closedDays ?? [],
      notes: Object.fromEntries((r.dayNotes ?? []).map((n) => [n.date, n.body])),
      dayTypes: r.dayTypes.map(normaliseDayType),
      assignments,
      weighIns: r.weighIns.map((w) => ({ ...w, weight_kg: Number(w.weight_kg), official: w.official !== false })),
      whoopRates: rates.byActivity,
      whoopNamed: rates.byName,
    },
    plan: r.plan.map(normalisePlanItem),
    visibleFrom: r.visibleFrom ?? null,
    checkins: Object.fromEntries((r.checkins ?? []).map((x) => normaliseCheckin(x)).map((x) => [x.date, x])),
  };
}

/** A client's week and the day's plan. */
export async function loadClientWeek(clientId: string, date: string) {
  const { weekStart, from, to } = viewWindow(date);
  const r = await call<ViewResponse>({ action: 'view', clientId, from, to, planDate: date });
  return weekFromView(r, weekStart);
}

/** Your coaches (fetched once per app session unless refreshed), for names in messages. */
let coachesCache: Promise<Person[]> | null = null;
export function myCoaches(refresh = false): Promise<Person[]> {
  if (refresh || !coachesCache) coachesCache = getAccess().then((a) => a.coaches).catch(() => []);
  return coachesCache;
}

// ───────────── day reviews ─────────────

/** A coach's verdict on a day (the same list as the coach edge function's). */
export const VERDICTS = { great: 'Great day', good: 'On track', mixed: 'Mixed day', off: 'Off track' } as const;
export type Verdict = keyof typeof VERDICTS;
/** Whether someone met the day's expectations, in their coach's view. */
export const MET = { yes: 'Met expectations', partly: 'Partly met expectations', no: 'Didn’t meet expectations' } as const;
export type Met = keyof typeof MET;

/** A coach's review of one day of someone's diary: a verdict and an optional comment. */
export interface DayReview {
  id: string;
  owner_id: string;
  coach_id: string;
  date: string;
  /** Null for a comment without a verdict. */
  verdict: Verdict | null;
  comment: string | null;
  /** Whether they met the day's expectations (null: not said). */
  met: Met | null;
  coach_name: string | null;
  created_at: string;
  updated_at: string;
}

const REVIEW_COLUMNS = 'id,owner_id,coach_id,date,verdict,comment,met,coach_name,created_at,updated_at';

/** Reviews your day (replacing your earlier review of it) and notifies them. */
/** Review a client's day: a verdict, a comment, or both (they're notified). */
export async function sendDayReview(clientId: string, date: string, verdict: Verdict | null, comment: string, met: Met | null = null): Promise<DayReview> {
  const r = await call<{ review: DayReview }>({ action: 'review', clientId, date, verdict, comment, met });
  return r.review;
}

/** Your review of someone's day, if you've reviewed it. */
export async function myReviewOf(me: string, clientId: string, date: string): Promise<DayReview | null> {
  const r = await supabase.from('day_reviews').select(REVIEW_COLUMNS).eq('owner_id', clientId).eq('coach_id', me).eq('date', date).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data as DayReview | null) ?? null;
}

/** Your coaches' reviews of one of your days. */
export async function reviewsOfMyDay(me: string, date: string): Promise<DayReview[]> {
  const [r] = await Promise.all([supabase.from('day_reviews').select(REVIEW_COLUMNS).eq('owner_id', me).eq('date', date).order('updated_at'), loadNicknames()]);
  if (r.error) throw new Error(r.error.message);
  return ((r.data as DayReview[]) ?? []).map((v) => ({ ...v, coach_name: nicknameOf(v.coach_id) ?? v.coach_name }));
}

// ───────────── expectations and checklist ─────────────

const CHECKLIST_COLUMNS = 'owner_id,coach_id,added_by,expectations,items,coach_name,updated_at,starts_on,ends_on';

/** When a checklist applies: from a day (null: from the start) to a day (null: no end date). */
export type ChecklistDates = { startsOn: string | null; endsOn: string | null };

/** Sets your expectations and checklist for someone (replacing the last) and notifies them. */
export async function saveChecklist(clientId: string, expectations: string, items: ChecklistItem[], dates?: ChecklistDates): Promise<CoachChecklist> {
  const r = await call<{ checklist: CoachChecklist }>({ action: 'checklist', clientId, expectations, items, ...dates });
  return r.checklist;
}

/** The checklists for someone's diary that you can see: all of yours, or yours for theirs as a coach. */
export async function checklistsFor(ownerId: string): Promise<CoachChecklist[]> {
  const [r] = await Promise.all([supabase.from('coach_checklists').select(CHECKLIST_COLUMNS).eq('owner_id', ownerId).order('updated_at'), loadNicknames()]);
  if (r.error) throw new Error(r.error.message);
  return ((r.data ?? []) as CoachChecklist[]).map((l) => ({
    ...l,
    items: Array.isArray(l.items) ? l.items : [],
    // Your name for the coach (not for "someone not on aCcountable", whose list is under your own id).
    coach_name: (l.coach_id !== ownerId && nicknameOf(l.coach_id)) || l.coach_name,
  }));
}

/**
 * Saves a checklist you added yourself, for tasks a coach gave you in person: `coachId` is a linked
 * coach (who sees it too) or your own id for someone not on aCcountable, named by `coachName`.
 */
export async function saveOwnChecklist(
  me: string,
  coachId: string,
  coachName: string,
  expectations: string,
  items: ChecklistItem[],
  dates: ChecklistDates,
): Promise<void> {
  const clean = items.filter((i) => i.title.trim()).map((i) => ({ ...i, title: i.title.trim().slice(0, 120) }));
  const r = await supabase.from('coach_checklists').upsert(
    {
      owner_id: me,
      coach_id: coachId,
      added_by: 'client',
      coach_name: coachName.trim().slice(0, 80) || null,
      expectations: expectations.trim().slice(0, 2000) || null,
      items: clean.slice(0, 20),
      starts_on: dates.startsOn,
      ends_on: dates.endsOn,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'owner_id,coach_id,added_by' },
  );
  if (r.error) throw new Error(r.error.message);
}

/** Removes a checklist you added yourself. */
export async function deleteOwnChecklist(me: string, coachId: string): Promise<void> {
  const r = await supabase.from('coach_checklists').delete().eq('owner_id', me).eq('coach_id', coachId).eq('added_by', 'client');
  if (r.error) throw new Error(r.error.message);
}

/** Ticks for someone's diary in these periods (days, and weeks by their Monday). */
export async function ticksFor(ownerId: string, periods: string[]): Promise<ChecklistTick[]> {
  const r = await supabase.from('checklist_ticks').select('coach_id,item_id,period').eq('owner_id', ownerId).in('period', periods);
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as ChecklistTick[];
}

/** Ticks one of your items off (or back on). */
export async function setTick(ownerId: string, coachId: string, itemId: string, period: string, done: boolean): Promise<void> {
  const q = done
    ? supabase.from('checklist_ticks').upsert({ owner_id: ownerId, coach_id: coachId, item_id: itemId, period }, { onConflict: 'owner_id,coach_id,item_id,period', ignoreDuplicates: true })
    : supabase.from('checklist_ticks').delete().eq('owner_id', ownerId).eq('coach_id', coachId).eq('item_id', itemId).eq('period', period);
  const { error } = await q;
  if (error) throw new Error(error.message);
}
