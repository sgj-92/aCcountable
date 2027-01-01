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

import { diaryView, pushTo } from '../_shared/diary-view.ts';
import {
  checklistInput,
  cleanCode,
  inviteProblem,
  MIN_PASSWORD,
  newCode,
  MET,
  reviewInput,
  shareFrom,
  checkinSummary,
  shortDay,
  validEmail,
  VERDICTS,
  viewRange,
  visibleRange,
  type Invite,
} from './logic.ts';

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
  // Tell the inviter it worked.
  const them = await nameOf(db, joinerId);
  const who = them.name || them.email || 'Someone';
  await pushTo(db, invite.owner_id, {
    title: `${who} accepted your invite`,
    body: invite.mutual ? 'You’re connected: you can see each other’s days now.' : 'You’re connected: they can see your days now.',
    data: { type: 'joined', other: joinerId, name: who },
  }).catch(() => 0);
  return null;
}

async function nameOf(db: SupabaseClient, id: string): Promise<{ name: string | null; email: string | null }> {
  const [p, u] = await Promise.all([
    db.from('profiles').select('display_name').eq('id', id).maybeSingle(),
    db.auth.admin.getUserById(id),
  ]);
  return { name: (p.data?.display_name as string | null) ?? null, email: u.data.user?.email ?? null };
}

// ───────────── a client's Journey, for their coach ─────────────

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

/** Every row of a query, a thousand at a time. */
async function every<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < 10; page++) {
    const r = await query(page * 1000, page * 1000 + 999);
    if (r.error) return out;
    const rows = (r.data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/**
 * The rows the app's Journey draws (see src/lib/journey.ts), for one client: nothing dated before
 * the day they share from, and only the viewer's own verdicts on their days.
 */
async function journeyRows(db: ReturnType<typeof admin>, ownerId: string, viewerId: string, today: string, visibleFrom: string | null) {
  const yearBack = addDays(today, -365);
  const from = visibleFrom && visibleFrom > yearBack ? visibleFrom : yearBack;
  const ahead = addDays(today, 28);
  const [weighIns, sessions, workouts, checkins, reviews, food, targets, closed, plan, program, dayTypes, assignments] = await Promise.all([
    every((a, b) => db.from('weigh_ins').select('date,weight_kg,official').eq('user_id', ownerId).gte('date', from).order('date').range(a, b)),
    every((a, b) =>
      db.from('training_sessions').select('id,date,activity,whoop_activity,duration_min,actual_duration_min,intensity,missed').eq('user_id', ownerId)
        .gte('date', from)
        .lte('date', today)
        .order('date')
        .range(a, b),
    ),
    every((a, b) => db.from('workouts').select('session_id,title').eq('user_id', ownerId).gte('date', from).not('session_id', 'is', null).range(a, b)),
    every((a, b) => db.from('day_checkins').select('date,eating,effort').eq('user_id', ownerId).gte('date', from).range(a, b)),
    every((a, b) =>
      db.from('day_reviews').select('date,verdict,coach_name,comment,coach_id,met').eq('owner_id', ownerId).eq('coach_id', viewerId).gte('date', from).order('updated_at').range(a, b),
    ),
    every<{ date: string; kcal: number }>((a, b) => db.from('food_entries').select('date,kcal').eq('user_id', ownerId).gte('date', from).lte('date', today).range(a, b)),
    every((a, b) => db.from('day_targets').select('date,kcal').eq('user_id', ownerId).gte('date', from).lte('date', today).range(a, b)),
    every((a, b) => db.from('closed_days').select('date').eq('user_id', ownerId).gte('date', from).range(a, b)),
    db.from('training_plans').select('id,name,start_date,weeks,phases').eq('user_id', ownerId).eq('status', 'active').maybeSingle(),
    db.from('programs').select('name,start_date,weeks,repeats,days,notes,applied_through').eq('user_id', ownerId).maybeSingle(),
    db.from('day_types').select('id,name').eq('user_id', ownerId).order('position'),
    every<{ date: string; day_type_id: string; position?: number }>((a, b) =>
      db.from('day_assignments').select('date,day_type_id,position').eq('user_id', ownerId).gte('date', from).lte('date', ahead).range(a, b),
    ),
  ]);
  // Messages between this coach and the client about a day.
  const messages = await every((a, b) =>
    db
      .from('coach_messages')
      .select('coach_id,sender,body,context,created_at')
      .eq('owner_id', ownerId)
      .eq('coach_id', viewerId)
      .eq('context->>type', 'day')
      .gte('context->>date', from)
      .order('created_at')
      .range(a, b),
  );
  const planSessions = plan.data
    ? await every<{ date: string }>((a, b) =>
        db.from('plan_sessions').select('id,date,title,duration_min,intensity,status').eq('plan_id', plan.data!.id).gte('date', from).order('date').order('position').range(a, b),
      )
    : [];
  const eaten: Record<string, number> = {};
  for (const f of food) eaten[f.date] = (eaten[f.date] ?? 0) + f.kcal;
  const byDate: Record<string, string[]> = {};
  for (const a of [...assignments].sort((x, y) => (x.position ?? 0) - (y.position ?? 0))) (byDate[a.date] ??= []).push(a.day_type_id);
  // The program's days ahead count only from the date they share from.
  const program_ = program.data && (!visibleFrom || ahead >= visibleFrom) ? program.data : null;
  return {
    weighIns,
    sessions,
    workouts,
    checkins,
    reviews,
    eaten,
    targets,
    closed,
    plan: plan.data ? { name: plan.data.name, start_date: plan.data.start_date, weeks: plan.data.weeks, phases: plan.data.phases } : null,
    planSessions,
    program: program_,
    dayTypes: dayTypes.data ?? [],
    assignments: byDate,
    messages,
  };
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
    case 'share-back': {
      // Share your diary with someone who already shares theirs with you (your client, say): no
      // invite needed, as you're already connected. They're told by a notification.
      const clientId = typeof body.clientId === 'string' ? body.clientId : '';
      const from = shareFrom(body.from);
      const kind: Kind = body.kind === 'coach' ? 'coach' : 'support';
      if (!clientId || clientId === user.id || from === undefined) return json({ error: 'Invalid request' }, 400);
      const theirs = await db.from('coach_links').select('owner_id').eq('owner_id', clientId).eq('coach_id', user.id).maybeSingle();
      if (!theirs.data) return json({ error: 'You can only share straight back with someone who shares with you. Send them an invite instead.' }, 403);
      const already = await db.from('coach_links').select('owner_id').eq('owner_id', user.id).eq('coach_id', clientId).maybeSingle();
      const l = await db
        .from('coach_links')
        .upsert({ owner_id: user.id, coach_id: clientId, kind, visible_from: from }, { onConflict: 'owner_id,coach_id' });
      if (l.error) return json({ error: l.error.message }, 500);
      if (!already.data) {
        const me = await nameOf(db, user.id);
        const who = me.name || me.email || 'Someone';
        await pushTo(db, clientId, {
          title: `${who} is sharing with you`,
          body: `You can now see ${who}’s days${from && from > new Date().toISOString().slice(0, 10) ? ` from ${shortDay(from)}` : ''}, and you’ll hear when they check in.`,
          data: { type: 'checkin', date: new Date().toISOString().slice(0, 10), other: user.id, name: who },
        });
      }
      return json({ ok: true, visibleFrom: from });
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
      const from = await nameOf(db, user.id);
      const sent = await pushTo(db, to, {
        title: from.name || from.email || 'aCcountable',
        body: String(m.data.body),
        data: { type: 'message', other: user.id, name: from.name || from.email || '' },
      });
      return json({ ok: true, sent });
    }
    case 'review': {
      // A coach's review of one day of a client's diary (replacing any earlier one), and a
      // notification to the client.
      const r = reviewInput(body);
      if (!r) return json({ error: 'That review isn’t valid.' }, 400);
      const linked = await db
        .from('coach_links')
        .select('visible_from')
        .eq('owner_id', r.clientId)
        .eq('coach_id', user.id)
        .maybeSingle();
      if (!linked.data) return json({ error: 'You don’t have access to this diary.' }, 403);
      const from = linked.data.visible_from as string | null;
      if (from && r.date < from) return json({ error: 'They don’t share that day with you.' }, 403);
      const me = await nameOf(db, user.id);
      const who = me.name || me.email || 'Your coach';
      const saved = await db
        .from('day_reviews')
        .upsert(
          {
            owner_id: r.clientId,
            coach_id: user.id,
            date: r.date,
            verdict: r.verdict,
            comment: r.comment,
            met: r.met,
            coach_name: who,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'owner_id,coach_id,date' },
        )
        .select('id,owner_id,coach_id,date,verdict,comment,met,coach_name,created_at,updated_at')
        .single();
      if (saved.error) return json({ error: saved.error.message }, 500);
      const head = [r.verdict ? VERDICTS[r.verdict] : null, r.met ? MET[r.met] : null].filter(Boolean).join(' · ');
      const sent = await pushTo(db, r.clientId, {
        title: r.verdict ? `${who} reviewed your day` : r.comment ? `${who} commented on your day` : `${who} checked your day`,
        body: `${head ? `${head} · ` : ''}${shortDay(r.date)}${r.comment ? `: ${r.comment}` : ''}`,
        data: { type: 'review', date: r.date, other: user.id, name: who },
      });
      return json({ review: saved.data, sent });
    }
    case 'checkin': {
      // Someone on the simple version checked in for a day: tell the people they share it with,
      // once a day (later edits don't notify again).
      const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : '';
      if (!date) return json({ error: 'Invalid request' }, 400);
      const row = await db
        .from('day_checkins')
        .select('eating,rest,training_note,notified_at')
        .eq('user_id', user.id)
        .eq('date', date)
        .maybeSingle();
      if (!row.data) return json({ error: 'No check-in for that day.' }, 404);
      if (row.data.notified_at) return json({ sent: 0, already: true });
      // Only today's (or yesterday's, late at night) check-in notifies anyone.
      const now = Date.now();
      if (Math.abs(Date.parse(date) - now) > 2 * 86_400_000) return json({ sent: 0 });
      const [me, links, sessions] = await Promise.all([
        nameOf(db, user.id),
        db.from('coach_links').select('coach_id,visible_from').eq('owner_id', user.id),
        db.from('training_sessions').select('id').eq('user_id', user.id).eq('date', date),
      ]);
      const who = me.name || me.email || 'Someone';
      const viewers = (links.data ?? []).filter((l) => !l.visible_from || (l.visible_from as string) <= date).map((l) => l.coach_id as string);
      const text = checkinSummary(row.data.eating as string | null, row.data.rest === true, (sessions.data ?? []).length, row.data.training_note as string | null);
      let sent = 0;
      for (const id of viewers) {
        sent += await pushTo(db, id, {
          title: `${who} checked in`,
          body: `${shortDay(date)} · ${text}`,
          data: { type: 'checkin', date, other: user.id, name: who },
        });
      }
      await db.from('day_checkins').update({ notified_at: new Date().toISOString() }).eq('user_id', user.id).eq('date', date);
      return json({ sent, viewers: viewers.length });
    }
    case 'checklist': {
      // A coach's expectations and daily/weekly checklist for a client (replacing the last), and a
      // notification to the client.
      const r = checklistInput(body);
      if (!r) return json({ error: 'That checklist isn’t valid: up to 20 items of 120 characters.' }, 400);
      const linked = await db.from('coach_links').select('owner_id').eq('owner_id', r.clientId).eq('coach_id', user.id).maybeSingle();
      if (!linked.data) return json({ error: 'You don’t have access to this diary.' }, 403);
      const before = await db
        .from('coach_checklists')
        .select('expectations,items,starts_on,ends_on')
        .eq('owner_id', r.clientId)
        .eq('coach_id', user.id)
        .eq('added_by', 'coach')
        .maybeSingle();
      const me = await nameOf(db, user.id);
      const who = me.name || me.email || 'Your coach';
      const saved = await db
        .from('coach_checklists')
        .upsert(
          {
            owner_id: r.clientId,
            coach_id: user.id,
            added_by: 'coach',
            expectations: r.expectations,
            items: r.items,
            coach_name: who,
            updated_at: new Date().toISOString(),
            ...(r.startsOn !== undefined ? { starts_on: r.startsOn, ends_on: r.endsOn ?? null } : {}),
          },
          { onConflict: 'owner_id,coach_id,added_by' },
        )
        .select('owner_id,coach_id,added_by,expectations,items,coach_name,updated_at,starts_on,ends_on')
        .single();
      if (saved.error) return json({ error: saved.error.message }, 500);
      // Only tell them when something they'd see changed.
      const changed =
        (before.data?.expectations ?? null) !== r.expectations ||
        JSON.stringify(before.data?.items ?? []) !== JSON.stringify(r.items) ||
        (r.startsOn !== undefined && ((before.data?.starts_on ?? null) !== r.startsOn || (before.data?.ends_on ?? null) !== (r.endsOn ?? null)));
      const sent = changed
        ? await pushTo(db, r.clientId, {
            title: `${who} updated your checklist`,
            body: r.items.length
              ? `${r.items.length} item${r.items.length === 1 ? '' : 's'}: ${r.items.map((i) => i.title).join(', ')}`.slice(0, 180)
              : r.expectations
                ? r.expectations.slice(0, 180)
                : 'Their checklist is cleared.',
            data: { type: 'checklist', other: user.id, name: who },
          })
        : 0;
      return json({ checklist: saved.data, sent });
    }
    case 'journey': {
      // A client's Journey: a year of their days and what's planned ahead, from the date they share from.
      const clientId = typeof body.clientId === 'string' ? body.clientId : '';
      const today = typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
      if (!clientId) return json({ error: 'Invalid request' }, 400);
      const linked = await db.from('coach_links').select('visible_from').eq('owner_id', clientId).eq('coach_id', user.id).maybeSingle();
      if (!linked.data) return json({ error: 'You don’t have access to this diary.' }, 403);
      const visibleFrom = (linked.data.visible_from as string | null) ?? null;
      return json({ visibleFrom, ...(await journeyRows(db, clientId, user.id, today, visibleFrom)) });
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
      const view = await diaryView(db, clientId, range, visibleFrom, planDate);
      if (view.error) return json({ error: view.error }, 500);
      return json(view.data);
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
