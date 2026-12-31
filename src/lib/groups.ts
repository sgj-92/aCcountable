/**
 * Accountability groups: people on the same journey who see each other's day (food, training,
 * steps and weigh-ins). Everything about other members goes through the `groups` edge function,
 * which checks you're in the group; see supabase/functions/groups.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { Meal } from './api';
import { COACH_SITE, viewWindow, weekFromView, type ViewResponse } from './coach';
import { today } from './dates';
import { loadNicknames, withNickname } from './nicknames';
import type { Activity } from './nutrition';
import { supabase } from './supabase';

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('groups', { body });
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
    if (!message && /not found|404/i.test(error.message)) message = 'Groups aren’t switched on yet. Try again in a few minutes.';
    throw new Error(message ?? (error.message || 'Something went wrong'));
  }
  return data as T;
}

export interface GroupMember {
  id: string;
  name: string | null;
  role: 'owner' | 'member';
  joinedAt: string;
  you: boolean;
}

export interface Group {
  id: string;
  name: string;
  code: string;
  role: 'owner' | 'member';
  /** The group sees your data from this date (null: all of it). */
  visibleFrom: string | null;
  members: GroupMember[];
}

export interface BoardFood {
  name: string;
  meal: Meal;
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
}

export interface BoardSession {
  date: string;
  activity: Activity;
  whoop_activity: string | null;
  duration_min: number;
  actual_duration_min: number | null;
  actual_kcal: number | null;
  start_time: string | null;
}

export interface BoardMember {
  id: string;
  name: string | null;
  you: boolean;
  role: 'owner' | 'member';
  visibleFrom: string | null;
  /** The date is before they share from: nothing to show. */
  hidden: boolean;
  mealSlots: unknown;
  /** The day's target as their app worked it out (null until they've opened it that day). */
  target: { kcal: number; protein_g: number } | null;
  food: BoardFood[];
  /** Days in the week to this date with food logged. */
  loggedDays: string[];
  note: string | null;
  closed: boolean;
  closedDays: string[];
  diaryOnly: boolean;
  /** The week to this date. */
  sessions: BoardSession[];
  /** From their training plan, for this date. */
  planned: { date: string; title: string; activity: Activity; duration_min: number; status: string }[];
  /** The week to this date. */
  steps: { date: string; steps: number }[];
  /** The last 120 days. */
  weighIns: { date: string; weight_kg: number }[];
  cheers: { count: number; mine: boolean };
}

export interface Board {
  group: { id: string; name: string; code: string };
  date: string;
  members: BoardMember[];
}

export const listGroups = async () => {
  const [r] = await Promise.all([call<{ groups: Group[] }>({ action: 'list' }), loadNicknames()]);
  return r.groups.map((g) => ({ ...g, members: g.members.map((m) => (m.you ? m : withNickname(m))) }));
};
export const createGroup = (name: string) =>
  call<{ group: { id: string; name: string; code: string } }>({ action: 'create', name, today: today() }).then((r) => r.group);
/** `shareHistory`: the group sees everything you've logged; otherwise from today. */
export const joinGroup = (code: string, shareHistory: boolean) =>
  call<{ group: { id: string; name: string }; already?: boolean }>({ action: 'join', code, shareHistory, today: today() });
export const leaveGroup = (groupId: string) => call({ action: 'leave', groupId });
export const removeMember = (groupId: string, userId: string) => call({ action: 'remove', groupId, userId });
export const renameGroup = (groupId: string, name: string) => call({ action: 'rename', groupId, name });
export const replaceGroupCode = (groupId: string) => call<{ code: string }>({ action: 'new-code', groupId }).then((r) => r.code);
/** From when the group sees your data (null: all of it). */
export const setGroupShareFrom = (groupId: string, from: string | null) => call({ action: 'share-from', groupId, from });
export const loadBoard = async (groupId: string, date: string) => {
  const [b] = await Promise.all([call<Board>({ action: 'board', groupId, date }), loadNicknames()]);
  return { ...b, members: b.members.map((m) => (m.you ? m : withNickname(m))) };
};
/** A high five for someone's day (or take it back). */
export const cheer = (groupId: string, toId: string, date: string, on: boolean) => call({ action: 'cheer', groupId, toId, date, on });

/** One member's week, shaped like your own so the screen can work it out the same way. */
export async function loadMemberWeek(groupId: string, userId: string, date: string) {
  const { weekStart, from, to } = viewWindow(date);
  const r = await call<ViewResponse>({ action: 'member', groupId, userId, from, to, planDate: date });
  return weekFromView(r, weekStart);
}

/** The group a code is for, before joining (works signed out too). Null when there's none. */
export async function peekGroupCode(code: string): Promise<{ name: string; members: number } | null> {
  const { data, error } = await supabase.rpc('group_for_code', { code });
  if (error) return null;
  const row = (data as { name: string; members: number }[] | null)?.[0];
  return row ? { name: row.name, members: Number(row.members) } : null;
}

/** Where a group's invite opens: the web app's join page. */
export const groupLink = (code: string) => `${COACH_SITE}/group-join?code=${code}`;
/** "K7QM-3XPA": easier to read out or type. */
export const prettyGroupCode = (code: string) => code.replace(/^(.{4})(.{4})$/, '$1-$2');

/** The group the Community tab shows. */
export const PICKED_GROUP = 'community-group';
export const pickGroup = (id: string) => AsyncStorage.setItem(PICKED_GROUP, id).catch(() => {});

/** A group code to join once signed in (from an invite link opened while signed out). */
const PENDING = 'pending-group-code';
export const setPendingGroupCode = (code: string) => AsyncStorage.setItem(PENDING, code).catch(() => {});
export async function takePendingGroupCode(): Promise<string | null> {
  const code = await AsyncStorage.getItem(PENDING).catch(() => null);
  if (code) await AsyncStorage.removeItem(PENDING).catch(() => {});
  return code;
}

/** The message sent with a group's invite: the link, and the code (it also works to sign up). */
export function groupInviteMessage(name: string, code: string) {
  return `Join my accountability group “${name}” in aCcountable, so we can keep each other on track: ${groupLink(code)}\n\nGroup code: ${prettyGroupCode(code)} (new to aCcountable? Use it as your invite code when you sign up).`;
}

// ───────────── your own numbers, for your groups ─────────────

/** A day's steps as saved from Health, or null with none. */
export async function getSteps(date: string): Promise<number | null> {
  const r = await supabase.from('daily_steps').select('steps').eq('date', date).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? Number(r.data.steps) : null;
}

/** Saves Health's daily step counts; returns the dates whose count changed (or is new). */
export async function saveSteps(rows: { date: string; steps: number }[]): Promise<string[]> {
  if (!rows.length) return [];
  const clean = rows.map((r) => ({ date: r.date, steps: Math.min(200000, Math.max(0, Math.round(r.steps))) }));
  const before = await supabase
    .from('daily_steps')
    .select('date,steps')
    .in(
      'date',
      clean.map((r) => r.date),
    );
  const had = new Map((before.data ?? []).map((r: { date: string; steps: number }) => [r.date, Number(r.steps)]));
  const changed = clean.filter((r) => had.get(r.date) !== r.steps);
  if (!changed.length) return [];
  const at = new Date().toISOString();
  const res = await supabase.from('daily_steps').upsert(
    changed.map((r) => ({ ...r, updated_at: at })),
    { onConflict: 'user_id,date' },
  );
  if (res.error) throw new Error(res.error.message);
  return changed.map((r) => r.date);
}

let published = '';
/** Saves the day's target as worked out here, so your groups see the same number you do. */
export async function publishTarget(date: string, kcal: number, proteinG: number): Promise<void> {
  const key = `${date}:${Math.round(kcal)}:${Math.round(proteinG)}`;
  if (key === published) return;
  published = key;
  const res = await supabase
    .from('day_targets')
    .upsert(
      { date, kcal: Math.max(0, Math.round(kcal)), protein_g: Math.max(0, Math.round(proteinG)), updated_at: new Date().toISOString() },
      { onConflict: 'user_id,date' },
    );
  if (res.error) published = '';
}
