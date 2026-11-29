-- A day can follow more than one day type ("HIIT + Padel"): one row per type, in the order picked.
alter table public.day_assignments add column if not exists position smallint not null default 0;
alter table public.day_assignments drop constraint if exists day_assignments_pkey;
alter table public.day_assignments add primary key (user_id, date, day_type_id);
