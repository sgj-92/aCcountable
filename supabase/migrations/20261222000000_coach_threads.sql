-- Several conversations with the coach, each one archivable or deletable, and replies that the
-- coach finishes in the background (so a long reply isn't cut off).

create table if not exists public.coach_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists coach_threads_user_updated on public.coach_threads (user_id, updated_at desc);

alter table public.coach_threads enable row level security;
do $$ begin
  create policy "coach_threads: read own" on public.coach_threads
    for select to authenticated using ((select auth.uid()) = user_id);
  create policy "coach_threads: insert own" on public.coach_threads
    for insert to authenticated with check ((select auth.uid()) = user_id);
  create policy "coach_threads: update own" on public.coach_threads
    for update to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  create policy "coach_threads: delete own" on public.coach_threads
    for delete to authenticated using ((select auth.uid()) = user_id);
exception when duplicate_object then null; end $$;

-- Each message belongs to a conversation; deleting the conversation deletes its messages.
alter table public.coach_chat
  add column if not exists thread_id uuid references public.coach_threads (id) on delete cascade;
create index if not exists coach_chat_thread_created on public.coach_chat (thread_id, created_at);

-- A reply the coach is still working on ('thinking'), finished ('done'), or that failed
-- ('failed', its content says why).
alter table public.coach_chat add column if not exists status text not null default 'done';
do $$ begin
  alter table public.coach_chat add constraint coach_chat_status_check check (status in ('thinking', 'done', 'failed'));
exception when duplicate_object then null; end $$;

-- The conversation so far becomes everyone's first one, named after its first message.
insert into public.coach_threads (user_id, title, created_at, updated_at)
select c.user_id,
       coalesce(
         nullif(left(regexp_replace((select c2.content from public.coach_chat c2
                                     where c2.user_id = c.user_id and c2.role = 'user'
                                     order by c2.created_at limit 1), '\s+', ' ', 'g'), 60), ''),
         'Conversation'),
       min(c.created_at), max(c.created_at)
from public.coach_chat c
where c.thread_id is null
group by c.user_id;

update public.coach_chat c
set thread_id = t.id
from public.coach_threads t
where c.thread_id is null
  and t.user_id = c.user_id
  and t.id = (select t2.id from public.coach_threads t2 where t2.user_id = c.user_id order by t2.created_at limit 1);
