// Supabase Edge Function: coach / PT access to a person's diary (read-only).
//
// People who keep you accountable: coaches and supporters. A link lets one person (the viewer,
// "coach_id") see another's diary ("owner_id"); a mutual connection is two links.
//
// Not signed in:
//   { action: "peek", code }                    → who the invite is from, and what it grants
//   { action: "join", code, email, password }  → creates the invitee's login and links it, using a
//     one-off invite (an email that already has a login signs in, then "accept"s).
// Signed in (Authorization: Bearer <user JWT>):
//   { action: "invite", mutual?, kind?, from? } → a new invite code (7 days, one use); `from`: they see
//     your diary from that date (omit for everything)
//   { action: "share-from", coachId, from }     → change from when someone sees your diary
//   { action: "access" }                        → who sees your diary, open invites, whose you see
//   { action: "notify", messageId }             → push the message you just sent to the other person
//   { action: "revoke", coachId? , code? }       → remove a coach, or cancel an invite
//   { action: "leave", ownerId }                → stop coaching someone
//   { action: "accept", code }                  → link the signed-in account as coach
//   { action: "view", clientId, from, to, planDate } → a client's data for those dates (if linked)
//
// Reading uses the service role, always filtered to the client and only after checking the link.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { cleanCode, inviteProblem, MIN_PASSWORD, newCode, shareFrom, validEmail, viewRange, visibleRange, type Invite } from './logic.ts';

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

type Kind = 'coach' | 'support';
const kindOf = (k: unknown): Kind => (k === 'support' ? 'support' : 'coach');

async function signedInUser(req: Request): Promise<{ id: string; email: string | null } | null> {
  const header = req.headers.get('Authorization');
  if (!header) return null;
  const { data, error } = await anon().auth.getUser(header.replace(/^Bearer\s+/i, ''));
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

type FullInvite = Invite & { mutual: boolean; kind: Kind; visible_from: string | null };

async function getInvite(db: SupabaseClient, code: string): Promise<FullInvite | null> {
  const r = await db.from('coach_invites').select('code,owner_id,expires_at,used_by,mutual,kind,visible_from').eq('code', code).maybeSingle();
  return (r.data as FullInvite | null) ?? null;
}

async function link(db: SupabaseClient, invite: FullInvite, joinerId: string): Promise<string | null> {
  if (invite.owner_id === joinerId) return 'That’s your own invite: send it to the person you want to connect with.';
  // They see the inviter's diary (from the invite's date); with a mutual invite, the inviter sees
  // theirs too, from the same date (the join screen says so before they accept).
  const from = invite.visible_from;
  const rows = [{ owner_id: invite.owner_id, coach_id: joinerId, kind: invite.kind, visible_from: from }];
  if (invite.mutual) rows.push({ owner_id: joinerId, coach_id: invite.owner_id, kind: invite.kind, visible_from: from });
  const l = await db.from('coach_links').upsert(rows, { onConflict: 'owner_id,coach_id' });
  if (l.error) return l.error.message;
  await db.from('coach_invites').update({ used_by: joinerId, used_at: new Date().toISOString() }).eq('code', invite.code);
  return null;
}

async function nameOf(db: SupabaseClient, id: string): Promise<{ name: string | null; email: string | null }> {
  const [p, u] = await Promise.all([
    db.from('profiles').select('display_name').eq('id', id).maybeSingle(),
    db.auth.admin.getUserById(id),
  ]);
  return { name: (p.data?.display_name as string | null) ?? null, email: u.data.user?.email ?? null };
}

// ───────────── not signed in: join with an invite ─────────────

async function peek(body: Record<string, unknown>) {
  const code = cleanCode(body.code);
  if (!code) return json({ error: 'That invite code isn’t valid.' }, 400);
  const db = admin();
  const invite = await getInvite(db, code);
  const problem = inviteProblem(invite);
  if (problem) return json({ error: problem }, 400);
  return json({
    ...(await nameOf(db, invite!.owner_id)),
    mutual: invite!.mutual,
    kind: invite!.kind,
    visibleFrom: invite!.visible_from,
  });
}

async function join(body: Record<string, unknown>) {
  const code = cleanCode(body.code);
  const email = validEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!code) return json({ error: 'That invite code isn’t valid.' }, 400);
  if (!email) return json({ error: 'Enter a valid email address.' }, 400);
  if (password.length < MIN_PASSWORD) return json({ error: `Use a password of at least ${MIN_PASSWORD} characters.` }, 400);

  const db = admin();
  const invite = await getInvite(db, code);
  const problem = inviteProblem(invite);
  if (problem) return json({ error: problem }, 400);

  // A new login for the coach. An email that already has one signs in first and accepts the
  // invite there (so this never checks anyone's password).
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (!created.data.user) {
    if (/already|registered|exists/i.test(created.error?.message ?? '')) {
      return json({ error: 'That email already has an aCcountable login: sign in with it below, then accept the invite.', existing: true }, 409);
    }
    console.error('create coach login', created.error?.message);
    return json({ error: 'Couldn’t create the login. Try again.' }, 500);
  }
  const err = await link(db, invite!, created.data.user.id);
  if (err) return json({ error: err }, 400);
  return json({ ok: true, ownerId: invite!.owner_id, ...(await nameOf(db, invite!.owner_id)) });
}

// ───────────── signed in ─────────────

async function signedIn(user: { id: string; email: string | null }, body: Record<string, unknown>) {
  const db = admin();
  switch (body.action) {
    case 'invite': {
      // At most 5 open invites at a time.
      const open = await db
        .from('coach_invites')
        .select('code', { count: 'exact', head: true })
        .eq('owner_id', user.id)
        .is('used_by', null)
        .gt('expires_at', new Date().toISOString());
      if ((open.count ?? 0) >= 5) return json({ error: 'You have 5 open invites. Cancel one first.' }, 400);
      const from = shareFrom(body.from);
      if (from === undefined) return json({ error: 'That date isn’t valid.' }, 400);
      const code = newCode();
      const r = await db
        .from('coach_invites')
        .insert({ code, owner_id: user.id, mutual: body.mutual === true, kind: kindOf(body.kind), visible_from: from })
        .select('code,expires_at,visible_from')
        .single();
      if (r.error) return json({ error: r.error.message }, 500);
      return json({ code: r.data.code, expiresAt: r.data.expires_at, visibleFrom: r.data.visible_from });
    }
    case 'share-from': {
      // Only the diary's owner changes this, for someone who sees it.
      const coachId = typeof body.coachId === 'string' ? body.coachId : '';
      const from = shareFrom(body.from);
      if (!coachId || from === undefined) return json({ error: 'Invalid request' }, 400);
      const r = await db.from('coach_links').update({ visible_from: from }).eq('owner_id', user.id).eq('coach_id', coachId).select('coach_id');
      if (r.error) return json({ error: r.error.message }, 500);
      if (!r.data?.length) return json({ error: 'They don’t see your diary.' }, 404);
      return json({ ok: true, visibleFrom: from });
    }
    case 'access': {
      const [coaches, invites, clients] = await Promise.all([
        db.from('coach_links').select('coach_id,created_at,kind,visible_from').eq('owner_id', user.id),
        db
          .from('coach_invites')
          .select('code,expires_at,visible_from')
          .eq('owner_id', user.id)
          .is('used_by', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at'),
        db.from('coach_links').select('owner_id,created_at,kind,visible_from').eq('coach_id', user.id),
      ]);
      return json({
        coaches: await Promise.all(
          (coaches.data ?? []).map(async (c) => ({
            id: c.coach_id,
            since: c.created_at,
            kind: c.kind,
            visibleFrom: c.visible_from,
            ...(await nameOf(db, c.coach_id)),
          })),
        ),
        invites: (invites.data ?? []).map((i) => ({ code: i.code, expiresAt: i.expires_at, visibleFrom: i.visible_from })),
        clients: await Promise.all(
          (clients.data ?? []).map(async (c) => ({
            id: c.owner_id,
            since: c.created_at,
            kind: c.kind,
            visibleFrom: c.visible_from,
            ...(await nameOf(db, c.owner_id)),
          })),
        ),
      });
    }
    case 'revoke': {
      if (typeof body.coachId === 'string') {
        await db.from('coach_links').delete().eq('owner_id', user.id).eq('coach_id', body.coachId);
      }
      const code = cleanCode(body.code);
      if (code) await db.from('coach_invites').delete().eq('owner_id', user.id).eq('code', code).is('used_by', null);
      return json({ ok: true });
    }
    case 'leave': {
      if (typeof body.ownerId === 'string') {
        await db.from('coach_links').delete().eq('coach_id', user.id).eq('owner_id', body.ownerId);
      }
      return json({ ok: true });
    }
    case 'accept': {
      const code = cleanCode(body.code);
      if (!code) return json({ error: 'That invite code isn’t valid.' }, 400);
      const invite = await getInvite(db, code);
      const problem = inviteProblem(invite);
      if (problem) return json({ error: problem }, 400);
      const err = await link(db, invite!, user.id);
      if (err) return json({ error: err }, 400);
      return json({ ok: true, ownerId: invite!.owner_id, ...(await nameOf(db, invite!.owner_id)) });
    }
    case 'notify': {
      // Push a message to the other person in the conversation; only its sender can ask.
      const id = typeof body.messageId === 'string' ? body.messageId : '';
      const m = await db.from('coach_messages').select('owner_id,coach_id,sender,body').eq('id', id).maybeSingle();
      if (!m.data) return json({ error: 'Message not found' }, 404);
      const senderId = m.data.sender === 'coach' ? m.data.coach_id : m.data.owner_id;
      if (senderId !== user.id) return json({ error: 'Not your message' }, 403);
      const to = m.data.sender === 'coach' ? m.data.owner_id : m.data.coach_id;
      const tokens = await db.from('push_tokens').select('token').eq('user_id', to);
      const list = (tokens.data ?? []).map((t) => t.token as string);
      if (!list.length) return json({ ok: true, sent: 0 });
      const from = await nameOf(db, user.id);
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(
          list.map((t) => ({
            to: t,
            title: from.name || from.email || 'aCcountable',
            body: String(m.data!.body).slice(0, 180),
            sound: 'default',
            channelId: 'messages',
            data: { type: 'message', other: user.id, name: from.name || from.email || '' },
          })),
        ),
      }).catch((e) => {
        console.error('push failed', e instanceof Error ? e.message : e);
        return null;
      });
      // Forget phones Expo says are gone.
      const tickets = res && res.ok ? ((await res.json()) as { data?: { status: string; details?: { error?: string } }[] }).data ?? [] : [];
      const gone = list.filter((_, i) => tickets[i]?.details?.error === 'DeviceNotRegistered');
      if (gone.length) await db.from('push_tokens').delete().in('token', gone);
      return json({ ok: true, sent: list.length - gone.length });
    }
    case 'view': {
      const clientId = typeof body.clientId === 'string' ? body.clientId : '';
      const asked = viewRange(body.from, body.to);
      if (!clientId || !asked) return json({ error: 'Invalid request' }, 400);
      const linked = await db
        .from('coach_links')
        .select('owner_id,visible_from')
        .eq('owner_id', clientId)
        .eq('coach_id', user.id)
        .maybeSingle();
      if (!linked.data) return json({ error: 'You don’t have access to this diary.' }, 403);
      // Nothing from before the date they share from (an empty range if it's after `to`).
      const visibleFrom = (linked.data.visible_from as string | null) ?? null;
      const range = visibleRange(asked, visibleFrom);
      const planDate = typeof body.planDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.planDate) ? body.planDate : range.to;
      const weighBack = new Date(Date.parse(range.to) - 120 * 86_400_000).toISOString().slice(0, 10);
      const weighFrom = visibleFrom && visibleFrom > weighBack ? visibleFrom : weighBack;
      const whoopFrom = visibleFrom ?? '0001-01-01';
      const planShown = !visibleFrom || planDate >= visibleFrom;
      const [profile, sessions, food, weighIns, whoop, diary, dayTypes, assignments, plan, closed, notes] = await Promise.all([
        db.from('profiles').select('*').eq('id', clientId).single(),
        db.from('training_sessions').select('*').eq('user_id', clientId).gte('date', range.from).lte('date', range.to).order('date').order('created_at'),
        db.from('food_entries').select('*').eq('user_id', clientId).gte('date', range.from).lte('date', range.to).order('created_at'),
        db.from('weigh_ins').select('id,date,weight_kg').eq('user_id', clientId).gte('date', weighFrom).order('date'),
        db.from('whoop_workouts').select('started_at,date,activity_name,activity,duration_min,kcal').eq('user_id', clientId).gte('date', whoopFrom).order('started_at', { ascending: false }).limit(400),
        db.from('diary_days').select('date').eq('user_id', clientId).gte('date', range.from).lte('date', range.to),
        db.from('day_types').select('id,name,position,kcal,protein_g,carbs_g,fat_g,sessions,meals,notes').eq('user_id', clientId).order('position'),
        db.from('day_assignments').select('*').eq('user_id', clientId).gte('date', range.from).lte('date', range.to),
        planShown
          ? db.from('plan_items').select('*').eq('user_id', clientId).eq('date', planDate).order('position')
          : Promise.resolve({ data: [] }),
        db.from('closed_days').select('date').eq('user_id', clientId).gte('date', range.from).lte('date', range.to),
        db.from('day_notes').select('date,body').eq('user_id', clientId).gte('date', range.from).lte('date', range.to),
      ]);
      if (profile.error) return json({ error: profile.error.message }, 500);
      return json({
        visibleFrom,
        profile: profile.data,
        sessions: sessions.data ?? [],
        food: food.data ?? [],
        weighIns: weighIns.data ?? [],
        whoop: whoop.data ?? [],
        diaryDays: (diary.data ?? []).map((d) => d.date),
        closedDays: (closed.data ?? []).map((d) => d.date),
        dayNotes: notes.data ?? [],
        dayTypes: dayTypes.data ?? [],
        assignments: assignments.data ?? [],
        plan: plan.data ?? [],
      });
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
  if (body.action === 'join') return join(body);
  if (body.action === 'peek') return peek(body);
  const user = await signedInUser(req);
  if (!user) return json({ error: 'Not signed in' }, 401);
  return signedIn(user, body);
});
