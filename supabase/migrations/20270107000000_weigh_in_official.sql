-- Weigh-ins: whether a reading counts for tracking. Off for a "habit" weigh-in that wasn't
-- taken under the usual conditions (e.g. after training and drinking, not first thing): it's
-- still shown, but left out of the trend, charts, targets and what others see of your progress.
alter table public.weigh_ins
  add column if not exists official boolean not null default true;
