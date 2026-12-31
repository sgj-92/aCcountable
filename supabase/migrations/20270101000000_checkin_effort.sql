-- Journey: rate your own effort for a day, beside how eating went (day_checkins.eating).
alter table public.day_checkins
  add column if not exists effort text check (effort in ('on', 'mostly', 'off'));

grant insert (effort) on public.day_checkins to authenticated;
grant update (effort) on public.day_checkins to authenticated;
