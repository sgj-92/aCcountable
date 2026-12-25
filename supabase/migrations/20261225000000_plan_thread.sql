-- The coach chat a plan was drafted in, so "Talk it through" opens that conversation.
alter table public.training_plans add column if not exists thread_id uuid references public.coach_threads (id) on delete set null;

-- Plans from before: the chat with the latest "draft" change made up to the plan's creation.
update public.training_plans p
set thread_id = (
  select c.thread_id
  from public.coach_chat c
  where c.user_id = p.user_id
    and c.thread_id is not null
    and c.changes @> '[{"kind": "draft"}]'::jsonb
    and c.created_at <= p.created_at + interval '10 minutes'
  order by c.created_at desc
  limit 1
)
where p.thread_id is null;
