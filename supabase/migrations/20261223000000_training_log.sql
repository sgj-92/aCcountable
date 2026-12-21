-- Training log: workouts you do on your own, set by set. A workout can come from your plan, from
-- a workout the coach suggested and you added, from an earlier workout, or from scratch.

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  activity text not null default 'strength' check (
    activity in ('run', 'cycle', 'swim', 'strength', 'hiit', 'row', 'sport', 'padel', 'tennis', 'walk', 'yoga', 'other')
  ),
  intensity text not null default 'moderate' check (intensity in ('easy', 'moderate', 'hard')),
  -- planned: ready to start (e.g. from the coach); active: under way; done: finished.
  status text not null default 'active' check (status in ('planned', 'active', 'done')),
  source text not null default 'self' check (source in ('self', 'plan', 'coach', 'repeat')),
  focus text not null default '' check (char_length(focus) <= 300),
  -- What was prescribed, before it's started: [{ name, detail, notes? }].
  plan jsonb not null default '[]' check (jsonb_typeof(plan) = 'array'),
  -- How long the coach meant it to take (planned workouts).
  planned_min integer check (planned_min between 1 and 600),
  notes text check (char_length(notes) <= 2000),
  plan_session_id uuid references public.plan_sessions (id) on delete set null,
  coach_chat_id uuid references public.coach_chat (id) on delete set null,
  -- The training it was logged as when finished (so the day's targets count it).
  session_id uuid references public.training_sessions (id) on delete set null,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workouts_user_date on public.workouts (user_id, date desc);
-- One workout under way at a time.
create unique index if not exists workouts_one_active on public.workouts (user_id) where status = 'active';

alter table public.workouts enable row level security;
do $$ begin
  create policy "workouts: own" on public.workouts
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;
drop trigger if exists workouts_touch on public.workouts;
create trigger workouts_touch before update on public.workouts
  for each row execute function public.touch_updated_at();

create table if not exists public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position smallint not null default 0,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- For history: the same exercise however it was capitalised or spaced.
  name_key text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  -- weight: kg × reps; reps: bodyweight reps; time: seconds; distance: km and time.
  kind text not null default 'weight' check (kind in ('weight', 'reps', 'time', 'distance')),
  -- The prescription it came with, e.g. "3 × 8–10 @ RPE 7".
  target text not null default '' check (char_length(target) <= 120),
  notes text check (char_length(notes) <= 500),
  -- [{ kg?, reps?, sec?, km?, rpe?, warmup?, done }]
  sets jsonb not null default '[]' check (jsonb_typeof(sets) = 'array' and jsonb_array_length(sets) <= 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists workout_exercises_workout on public.workout_exercises (workout_id, position);
create index if not exists workout_exercises_history on public.workout_exercises (user_id, name_key, created_at desc);

alter table public.workout_exercises enable row level security;
do $$ begin
  create policy "workout_exercises: own" on public.workout_exercises
    for all to authenticated
    using ((select auth.uid()) = user_id)
    with check (
      (select auth.uid()) = user_id
      and exists (select 1 from public.workouts w where w.id = workout_id and w.user_id = (select auth.uid()))
    );
exception when duplicate_object then null; end $$;
drop trigger if exists workout_exercises_touch on public.workout_exercises;
create trigger workout_exercises_touch before update on public.workout_exercises
  for each row execute function public.touch_updated_at();

-- Demonstration videos found for an exercise, shared by everyone (an exercise's demo isn't
-- personal). Written by the exercise-demo function only.
create table if not exists public.exercise_demos (
  name_key text primary key check (char_length(name_key) between 1 and 80),
  -- [{ id, title, channel, seconds? }], best first.
  videos jsonb not null default '[]' check (jsonb_typeof(videos) = 'array'),
  source text not null check (source in ('youtube', 'search')),
  created_at timestamptz not null default now()
);
alter table public.exercise_demos enable row level security;
do $$ begin
  create policy "exercise_demos: read" on public.exercise_demos for select to authenticated using (true);
exception when duplicate_object then null; end $$;

-- A workout the coach suggested in a reply: { date, title, activity, duration_min, intensity,
-- focus, exercises }. Adding it makes a planned workout that points back here (coach_chat_id).
alter table public.coach_chat add column if not exists workout jsonb check (workout is null or jsonb_typeof(workout) = 'object');

-- Finding a demo can call Claude too.
alter table public.ai_scans drop constraint if exists ai_scans_kind_check;
alter table public.ai_scans add constraint ai_scans_kind_check check (kind in ('photo', 'plan', 'coach', 'demo'));
