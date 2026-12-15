-- Training plans made with the in-app AI coach: a plan for a set number of weeks, its sessions
-- day by day (with exercises), and the conversation with the coach.

create table public.training_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  goal text not null default '' check (char_length(goal) <= 500),
  summary text not null default '' check (char_length(summary) <= 2000),
  start_date date not null,
  weeks integer not null check (weeks between 1 and 16),
  -- Phases as the coach set them out ([{ name, weeks, focus }]), for the overview.
  phases jsonb not null default '[]' check (jsonb_typeof(phases) = 'array'),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One plan on the go at a time; older ones are kept, archived.
create unique index training_plans_one_active on public.training_plans (user_id) where status = 'active';

alter table public.training_plans enable row level security;
create policy "training_plans: own" on public.training_plans
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create trigger training_plans_touch before update on public.training_plans
  for each row execute function public.touch_updated_at();

create table public.plan_sessions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.training_plans (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  position smallint not null default 0,
  activity text not null check (
    activity in ('run', 'cycle', 'swim', 'strength', 'hiit', 'row', 'sport', 'padel', 'tennis', 'walk', 'yoga', 'other')
  ),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  duration_min integer not null check (duration_min between 1 and 600),
  intensity text not null default 'moderate' check (intensity in ('easy', 'moderate', 'hard')),
  focus text not null default '' check (char_length(focus) <= 300),
  -- [{ name, detail, notes? }]: "Goblet squat", "3 × 10 @ RPE 7".
  exercises jsonb not null default '[]' check (jsonb_typeof(exercises) = 'array'),
  -- Which exercises are ticked off (their positions in the list).
  done_exercises smallint[] not null default '{}',
  status text not null default 'planned' check (status in ('planned', 'done', 'skipped', 'swapped')),
  -- The logged training that did it, when there is one.
  session_id uuid references public.training_sessions (id) on delete set null,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index plan_sessions_user_date on public.plan_sessions (user_id, date);
create index plan_sessions_plan on public.plan_sessions (plan_id);

alter table public.plan_sessions enable row level security;
create policy "plan_sessions: own" on public.plan_sessions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.training_plans p where p.id = plan_id and p.user_id = (select auth.uid()))
  );
create trigger plan_sessions_touch before update on public.plan_sessions
  for each row execute function public.touch_updated_at();

create table public.coach_chat (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  -- What the coach changed with this reply ([{ kind, text }]), shown under it.
  changes jsonb not null default '[]' check (jsonb_typeof(changes) = 'array'),
  created_at timestamptz not null default now()
);
create index coach_chat_user_created on public.coach_chat (user_id, created_at);

alter table public.coach_chat enable row level security;
create policy "coach_chat: read own" on public.coach_chat
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "coach_chat: insert own" on public.coach_chat
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "coach_chat: delete own" on public.coach_chat
  for delete to authenticated using ((select auth.uid()) = user_id);

-- The coach calls Claude too.
alter table public.ai_scans drop constraint if exists ai_scans_kind_check;
alter table public.ai_scans add constraint ai_scans_kind_check check (kind in ('photo', 'plan', 'coach'));
