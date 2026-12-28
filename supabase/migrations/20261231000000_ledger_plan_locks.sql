-- One Ledger Food Plan update at a time per day. Ledger can send the same day twice in quick
-- succession; reading a plan takes seconds, so both sends added the same foods. The function
-- claims the day here first, and a second send waits for the first to finish.
create table if not exists public.ledger_plan_locks (
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  locked_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.ledger_plan_locks enable row level security;
-- No policies: only the server (service role) uses it.
revoke all on public.ledger_plan_locks from anon, authenticated;

-- Foods already repeated by that: read the day's Ledger lines again on Ledger's next send,
-- which replaces the planned (not yet eaten) foods from those lines with one copy.
update public.plan_meals
set line_text = null
where ledger_line_id is not null and date >= current_date - 1;
