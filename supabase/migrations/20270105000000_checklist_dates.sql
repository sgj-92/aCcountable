-- When a checklist applies: from a day, to a day or with no end (null: no limit that way).
alter table public.coach_checklists add column if not exists starts_on date;
alter table public.coach_checklists add column if not exists ends_on date;
alter table public.coach_checklists drop constraint if exists coach_checklists_dates;
alter table public.coach_checklists
  add constraint coach_checklists_dates check (starts_on is null or ends_on is null or ends_on >= starts_on);
