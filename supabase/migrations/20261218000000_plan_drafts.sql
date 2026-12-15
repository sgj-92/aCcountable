-- Plans are talked through before they start: the coach saves a draft, which the person can look
-- through and keep refining in the chat; only they start it (it then becomes the active plan).
alter table public.training_plans drop constraint if exists training_plans_status_check;
alter table public.training_plans
  add constraint training_plans_status_check check (status in ('draft', 'active', 'archived'));

-- At most one draft at a time (a new draft replaces it).
create unique index if not exists training_plans_one_draft on public.training_plans (user_id) where status = 'draft';
