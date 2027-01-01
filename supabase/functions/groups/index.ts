// Supabase Edge Function: accountability groups. Everyone in a group sees everyone's day:
// food, training, steps and weigh-ins, from the date each member shares from.
//
// Signed in (Authorization: Bearer <user JWT>):
//   { action: "list" }                                   → your groups, with their members
//   { action: "create", name, today }                     → a new group (you're its owner)
//   { action: "join", code, shareHistory?, today }       → join with a group's code
//   { action: "leave", groupId }                          → leave (the next member becomes owner)
//   { action: "remove", groupId, userId }                 → owner: remove someone
//   { action: "rename", groupId, name }                   → owner: rename
//   { action: "new-code", groupId }                       → owner: replace the code (the old one stops working)
//   { action: "share-from", groupId, from }               → from when the group sees your data (null: all of it)
//   { action: "board", groupId, date }                    → everyone's day, for the group screen
//   { action: "member", groupId, userId, from, to, planDate } → one member's diary (same shape as coach "view")
//   { action: "cheer", groupId, toId, date, on }          → high five someone's day (or take it back)
//
// Reading uses the service role, always after checking both people are in the group.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { diaryView, pushTo } from '../_shared/diary-view.ts';
import { shareFrom, viewRange, visibleRange } from '../coach/logic.ts';
import { addDays, buildBoard, cleanGroupCode, groupName, isoDate, MAX_GROUPS, MAX_MEMBERS, newGroupCode, type BoardRows } from './logic.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = () => createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const anon = () => createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });

async function signedInUser(req: Request): Promise<string | null> {
  const header = req.headers.get('Authorization');
  if (!header) return null;
  const { data, error } = await anon().auth.getUser(header.replace(/^Bearer\s+/i, ''));
  return error || !data.user ? null : data.user.id;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

interface Membership {
  user_id: string;
  role: string;
  visible_from: string | null;
  joined_at: string;
}

async function members(db: SupabaseClient, groupId: string): Promise<Membership[]> {
  const r = await db.from('group_members').select('user_id,role,visible_from,joined_at').eq('group_id', groupId).order('joined_at');
  return (r.data as Membership[] | null) ?? [];
}

async function names(db: SupabaseClient, ids: string[]): Promise<Record<string, string | null>> {
  if (!ids.length) return {};
  const r = await db.from('profiles').select('id,display_name').in('id', ids);
  return Object.fromEntries((r.data ?? []).map((p) => [p.id as string, (p.display_name as string | null) ?? null]));
}

/** A code no other group has. */
async function freshCode(db: SupabaseClient): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = newGroupCode();
    const taken = await db.from('groups').select('id').eq('code', code).maybeSingle();
    if (!taken.data) return code;
  }
  throw new Error('Couldn’t make a code. Try again.');
}

async function handle(me: string, body: Record<string, unknown>) {
  const db = admin();
  const groupId = str(body.groupId);
  const mine = groupId
    ? ((await db.from('group_members').select('role').eq('group_id', groupId).eq('user_id', me).maybeSingle()).data as {
        role: string;
      } | null)
    : null;
  const needMember = () => (mine ? null : json({ error: 'You’re not in that group.' }, 403));
  const needOwner = () => needMember() ?? (mine!.role === 'owner' ? null : json({ error: 'Only the group’s owner can do that.' }, 403));

  switch (body.action) {
    case 'list': {
      const r = await db
        .from('group_members')
        .select('role,visible_from,joined_at,groups(id,name,code,created_at)')
        .eq('user_id', me)
        .order('joined_at');
      const rows = (r.data ?? []) as unknown as {
        role: string;
        visible_from: string | null;
        groups: { id: string; name: string; code: string; created_at: string } | null;
      }[];
      const groups = await Promise.all(
        rows
          .filter((g) => g.groups)
          .map(async (g) => {
            const ms = await members(db, g.groups!.id);
            const n = await names(db, ms.map((m) => m.user_id));
            return {
              id: g.groups!.id,
              name: g.groups!.name,
              code: g.groups!.code,
              role: g.role,
              visibleFrom: g.visible_from,
              members: ms.map((m) => ({ id: m.user_id, name: n[m.user_id] ?? null, role: m.role, joinedAt: m.joined_at, you: m.user_id === me })),
            };
          }),
      );
      return json({ groups });
    }
    case 'create': {
      const name = groupName(body.name);
      const today = isoDate(body.today) ?? new Date().toISOString().slice(0, 10);
      if (!name) return json({ error: 'Give the group a name (up to 60 characters).' }, 400);
      const count = await db.from('group_members').select('group_id', { count: 'exact', head: true }).eq('user_id', me);
      if ((count.count ?? 0) >= MAX_GROUPS) return json({ error: `You’re in ${MAX_GROUPS} groups already. Leave one first.` }, 400);
      const g = await db.from('groups').insert({ name, code: await freshCode(db), created_by: me }).select('id,name,code').single();
      if (g.error) return json({ error: g.error.message }, 500);
      const m = await db.from('group_members').insert({ group_id: g.data.id, user_id: me, role: 'owner', visible_from: today });
      if (m.error) {
        await db.from('groups').delete().eq('id', g.data.id);
        return json({ error: m.error.message }, 500);
      }
      return json({ group: g.data });
    }
    case 'join': {
      const code = cleanGroupCode(body.code);
      if (!code) return json({ error: 'That group code isn’t valid.' }, 400);
      const today = isoDate(body.today) ?? new Date().toISOString().slice(0, 10);
      const g = await db.from('groups').select('id,name').eq('code', code).maybeSingle();
      if (!g.data) return json({ error: 'No group has that code. Check it with whoever sent it.' }, 404);
      const ms = await members(db, g.data.id);
      if (ms.some((m) => m.user_id === me)) return json({ group: g.data, already: true });
      if (ms.length >= MAX_MEMBERS) return json({ error: 'That group is full.' }, 400);
      const count = await db.from('group_members').select('group_id', { count: 'exact', head: true }).eq('user_id', me);
      if ((count.count ?? 0) >= MAX_GROUPS) return json({ error: `You’re in ${MAX_GROUPS} groups already. Leave one first.` }, 400);
      const r = await db
        .from('group_members')
        .insert({ group_id: g.data.id, user_id: me, role: 'member', visible_from: body.shareHistory === true ? null : today });
      if (r.error) return json({ error: r.error.message }, 500);
      return json({ group: g.data });
    }
    case 'leave': {
      const denied = needMember();
      if (denied) return denied;
      await db.from('group_members').delete().eq('group_id', groupId).eq('user_id', me);
      const rest = await members(db, groupId);
      if (!rest.length) {
        await db.from('groups').delete().eq('id', groupId);
      } else if (mine!.role === 'owner' && !rest.some((m) => m.role === 'owner')) {
        // The longest-standing member looks after it now.
        await db.from('group_members').update({ role: 'owner' }).eq('group_id', groupId).eq('user_id', rest[0].user_id);
      }
      return json({ ok: true });
    }
    case 'remove': {
      const denied = needOwner();
      if (denied) return denied;
      const userId = str(body.userId);
      if (!userId || userId === me) return json({ error: 'Use “Leave group” to leave it yourself.' }, 400);
      await db.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId);
      return json({ ok: true });
    }
    case 'rename': {
      const denied = needOwner();
      if (denied) return denied;
      const name = groupName(body.name);
      if (!name) return json({ error: 'Give the group a name (up to 60 characters).' }, 400);
      await db.from('groups').update({ name }).eq('id', groupId);
      return json({ ok: true, name });
    }
    case 'new-code': {
      const denied = needOwner();
      if (denied) return denied;
      const code = await freshCode(db);
      await db.from('groups').update({ code }).eq('id', groupId);
      return json({ ok: true, code });
    }
    case 'share-from': {
      const denied = needMember();
      if (denied) return denied;
      const from = shareFrom(body.from);
      if (from === undefined) return json({ error: 'That date isn’t valid.' }, 400);
      await db.from('group_members').update({ visible_from: from }).eq('group_id', groupId).eq('user_id', me);
      return json({ ok: true, visibleFrom: from });
    }
    case 'board': {
      const denied = needMember();
      if (denied) return denied;
      const date = isoDate(body.date);
      if (!date) return json({ error: 'Invalid request' }, 400);
      const [g, ms] = await Promise.all([db.from('groups').select('id,name,code').eq('id', groupId).single(), members(db, groupId)]);
      const ids = ms.map((m) => m.user_id);
      const weekFrom = addDays(date, -6);
      const weighFrom = addDays(date, -120);
      const [profiles, targets, food, sessions, planned, steps, weighIns, closed, diary, notes, cheers] = await Promise.all([
        db.from('profiles').select('id,display_name,meal_slots').in('id', ids),
        db.from('day_targets').select('user_id,date,kcal,protein_g').in('user_id', ids).eq('date', date),
        db
          .from('food_entries')
          .select('user_id,date,name,meal,kcal,protein_g,carbs_g,fat_g,serving,grams,eaten_at,group_id,group_name,position,created_at')
          .in('user_id', ids)
          .gte('date', weekFrom)
          .lte('date', date)
          .order('created_at')
          .limit(5000),
        db
          .from('training_sessions')
          .select('user_id,date,activity,whoop_activity,duration_min,actual_duration_min,actual_kcal,start_time')
          .in('user_id', ids)
          .eq('missed', false)
          .gte('date', weekFrom)
          .lte('date', date)
          .order('date'),
        // Only sessions of a plan they've started (not a draft they're still talking through).
        db
          .from('plan_sessions')
          .select('user_id,date,title,activity,duration_min,status,training_plans!inner(status)')
          .in('user_id', ids)
          .eq('date', date)
          .eq('training_plans.status', 'active')
          .order('position'),
        db.from('daily_steps').select('user_id,date,steps').in('user_id', ids).gte('date', weekFrom).lte('date', date),
        db.from('weigh_ins').select('user_id,date,weight_kg').eq('official', true).in('user_id', ids).gte('date', weighFrom).lte('date', date).order('date'),
        db.from('closed_days').select('user_id,date').in('user_id', ids).gte('date', weekFrom).lte('date', date),
        db.from('diary_days').select('user_id,date').in('user_id', ids).eq('date', date),
        db.from('day_notes').select('user_id,date,body').in('user_id', ids).eq('date', date),
        db.from('group_cheers').select('from_id,to_id').eq('group_id', groupId).eq('date', date),
      ]);
      const rows = {
        date,
        me,
        members: ms,
        profiles: profiles.data ?? [],
        targets: targets.data ?? [],
        food: food.data ?? [],
        sessions: sessions.data ?? [],
        planned: (planned.data ?? []).map(({ training_plans: _p, ...s }) => s),
        steps: steps.data ?? [],
        weighIns: weighIns.data ?? [],
        closed: closed.data ?? [],
        diary: diary.data ?? [],
        notes: notes.data ?? [],
        cheers: cheers.data ?? [],
      } as BoardRows;
      return json({ group: g.data, date, members: buildBoard(rows) });
    }
    case 'member': {
      const denied = needMember();
      if (denied) return denied;
      const userId = str(body.userId);
      const asked = viewRange(body.from, body.to);
      if (!userId || !asked) return json({ error: 'Invalid request' }, 400);
      const them = await db.from('group_members').select('visible_from').eq('group_id', groupId).eq('user_id', userId).maybeSingle();
      if (!them.data) return json({ error: 'They’re not in this group.' }, 404);
      const visibleFrom = (them.data.visible_from as string | null) ?? null;
      const range = visibleRange(asked, visibleFrom);
      const planDate = isoDate(body.planDate) ?? range.to;
      const view = await diaryView(db, userId, range, visibleFrom, planDate);
      if (view.error) return json({ error: view.error }, 500);
      return json(view.data);
    }
    case 'cheer': {
      const denied = needMember();
      if (denied) return denied;
      const toId = str(body.toId);
      const date = isoDate(body.date);
      if (!toId || !date || toId === me) return json({ error: 'Invalid request' }, 400);
      const them = await db.from('group_members').select('user_id').eq('group_id', groupId).eq('user_id', toId).maybeSingle();
      if (!them.data) return json({ error: 'They’re not in this group.' }, 404);
      const key = { group_id: groupId, from_id: me, to_id: toId, date };
      if (body.on === false) {
        await db.from('group_cheers').delete().match(key);
        return json({ ok: true });
      }
      const r = await db.from('group_cheers').upsert(key, { onConflict: 'group_id,from_id,to_id,date', ignoreDuplicates: true }).select('date');
      if (r.error) return json({ error: r.error.message }, 500);
      // Only the first time (a new row): tell them.
      if (r.data?.length) {
        const [n, g] = await Promise.all([names(db, [me]), db.from('groups').select('name').eq('id', groupId).single()]);
        await pushTo(db, toId, {
          title: g.data?.name ?? 'aCcountable',
          body: `${n[me] || 'Someone'} high-fived your day`,
          data: { type: 'cheer', groupId, date },
        }).catch(() => 0);
      }
      return json({ ok: true });
    }
    default:
      return json({ error: 'Unknown action' }, 400);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  const me = await signedInUser(req);
  if (!me) return json({ error: 'Not signed in' }, 401);
  try {
    return await handle(me, body);
  } catch (e) {
    console.error('groups', e instanceof Error ? e.message : e);
    return json({ error: e instanceof Error ? e.message : 'Something went wrong' }, 500);
  }
});
