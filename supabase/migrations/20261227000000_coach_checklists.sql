-- What a coach expects of someone: notes on their expectations and a checklist of daily and
-- weekly items, one per coach per person. Written only by the coach edge function (which checks
-- the link and notifies them); the person ticks items off, in aCcountable or Ledger.
create table if not exists public.coach_checklists (
  owner_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  expectations text check (expectations is null or char_length(expectations) between 1 and 2000),
  -- [{ id, title, cadence: 'daily' | 'weekly' }]
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 20),
  -- The coach's name when they last changed it, to show without reading their profile.
  coach_name text,
  updated_at timestamptz not null default now(),
  primary key (owner_id, coach_id)
);

alter table public.coach_checklists enable row level security;

drop policy if exists "Read own checklists" on public.coach_checklists;
create policy "Read own checklists" on public.coach_checklists
  for select to authenticated
  using (
    (select auth.uid()) in (owner_id, coach_id)
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = coach_checklists.owner_id and l.coach_id = coach_checklists.coach_id
    )
  );

revoke insert, update, delete on public.coach_checklists from anon, authenticated;

-- An item ticked off: for the day (daily items) or the week starting that Monday (weekly items).
create table if not exists public.checklist_ticks (
  owner_id uuid not null references auth.users (id) on delete cascade,
  coach_id uuid not null references auth.users (id) on delete cascade,
  item_id text not null check (char_length(item_id) between 1 and 40),
  period date not null,
  done_at timestamptz not null default now(),
  primary key (owner_id, coach_id, item_id, period)
);

alter table public.checklist_ticks enable row level security;

drop policy if exists "Read own ticks" on public.checklist_ticks;
create policy "Read own ticks" on public.checklist_ticks
  for select to authenticated
  using (
    (select auth.uid()) in (owner_id, coach_id)
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = checklist_ticks.owner_id and l.coach_id = checklist_ticks.coach_id
    )
  );

-- Only the person ticks their own items, while they're linked to that coach.
drop policy if exists "Tick own items" on public.checklist_ticks;
create policy "Tick own items" on public.checklist_ticks
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.coach_links l
      where l.owner_id = checklist_ticks.owner_id and l.coach_id = checklist_ticks.coach_id
    )
  );

drop policy if exists "Untick own items" on public.checklist_ticks;
create policy "Untick own items" on public.checklist_ticks
  for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke update on public.checklist_ticks from anon, authenticated;
