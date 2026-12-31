-- 1. A coach can say whether the client met the day's expectations (yes, partly or no), alone or
--    with a verdict and comment.
alter table public.day_reviews add column if not exists met text;
do $$ begin
  alter table public.day_reviews add constraint day_reviews_met_check check (met is null or met in ('yes', 'partly', 'no'));
exception when duplicate_object then null; end $$;
alter table public.day_reviews drop constraint if exists day_reviews_verdict_or_comment;
alter table public.day_reviews add constraint day_reviews_verdict_or_comment
  check (verdict is not null or comment is not null or met is not null);

-- 2. Checklists a person adds themselves, for tasks a coach gave them in person: either for a
--    linked coach (who sees them too), or for someone not on aCcountable (coach_id = their own id,
--    coach_name = who gave them). One of each per coach, beside the coach's own.
alter table public.coach_checklists add column if not exists added_by text not null default 'coach';
do $$ begin
  alter table public.coach_checklists add constraint coach_checklists_added_by_check check (added_by in ('coach', 'client'));
exception when duplicate_object then null; end $$;
-- Only someone's own list can name themselves as the coach.
alter table public.coach_checklists drop constraint if exists coach_checklists_self_by_client;
alter table public.coach_checklists add constraint coach_checklists_self_by_client
  check (coach_id <> owner_id or added_by = 'client');

alter table public.coach_checklists drop constraint if exists coach_checklists_pkey;
alter table public.coach_checklists add primary key (owner_id, coach_id, added_by);

drop policy if exists "Read own checklists" on public.coach_checklists;
create policy "Read own checklists" on public.coach_checklists
  for select to authenticated
  using (
    (owner_id = (select auth.uid()) and coach_id = (select auth.uid()))
    or (
      (select auth.uid()) in (owner_id, coach_id)
      and exists (
        select 1 from public.coach_links l
        where l.owner_id = coach_checklists.owner_id and l.coach_id = coach_checklists.coach_id
      )
    )
  );

-- The person writes only their own added lists; a coach's list still goes through the coach function.
grant insert, update, delete on public.coach_checklists to authenticated;
revoke insert, update, delete on public.coach_checklists from anon;

drop policy if exists "Add own checklists" on public.coach_checklists;
create policy "Add own checklists" on public.coach_checklists
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and added_by = 'client'
    and (
      coach_id = (select auth.uid())
      or exists (select 1 from public.coach_links l where l.owner_id = coach_checklists.owner_id and l.coach_id = coach_checklists.coach_id)
    )
  );

drop policy if exists "Change own checklists" on public.coach_checklists;
create policy "Change own checklists" on public.coach_checklists
  for update to authenticated
  using (owner_id = (select auth.uid()) and added_by = 'client')
  with check (
    owner_id = (select auth.uid())
    and added_by = 'client'
    and (
      coach_id = (select auth.uid())
      or exists (select 1 from public.coach_links l where l.owner_id = coach_checklists.owner_id and l.coach_id = coach_checklists.coach_id)
    )
  );

drop policy if exists "Remove own checklists" on public.coach_checklists;
create policy "Remove own checklists" on public.coach_checklists
  for delete to authenticated
  using (owner_id = (select auth.uid()) and added_by = 'client');

-- Ticks on those lists: also allowed when the "coach" is the person themselves.
drop policy if exists "Read own ticks" on public.checklist_ticks;
create policy "Read own ticks" on public.checklist_ticks
  for select to authenticated
  using (
    (owner_id = (select auth.uid()) and coach_id = (select auth.uid()))
    or (
      (select auth.uid()) in (owner_id, coach_id)
      and exists (
        select 1 from public.coach_links l
        where l.owner_id = checklist_ticks.owner_id and l.coach_id = checklist_ticks.coach_id
      )
    )
  );

drop policy if exists "Tick own items" on public.checklist_ticks;
create policy "Tick own items" on public.checklist_ticks
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (
      coach_id = (select auth.uid())
      or exists (select 1 from public.coach_links l where l.owner_id = checklist_ticks.owner_id and l.coach_id = checklist_ticks.coach_id)
    )
  );
