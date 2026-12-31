-- Planned training that didn't happen: kept on the day (and on the Journey) as missed, instead of
-- being deleted. A missed session adds nothing to the day's target.
alter table public.training_sessions add column if not exists missed boolean not null default false;
