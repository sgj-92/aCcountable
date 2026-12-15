-- Changes the coach suggests to your running plan wait on its reply until you apply them:
-- { status: pending | applied | declined | replaced, ops: [...], changes: [{ kind, text }] }.
alter table public.coach_chat
  add column if not exists proposal jsonb check (proposal is null or jsonb_typeof(proposal) = 'object');

-- The coach function runs as you and marks a suggestion applied or declined.
drop policy if exists "coach_chat: update own" on public.coach_chat;
create policy "coach_chat: update own" on public.coach_chat
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create index if not exists coach_chat_pending on public.coach_chat (user_id) where proposal ->> 'status' = 'pending';
