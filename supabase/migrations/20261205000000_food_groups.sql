-- Foods grouped as one ("Latte w/ oat milk" = espresso + oat milk): entries sharing a group_id
-- show as one row with group_name, which opens to show what's in it. Ungrouping clears both.
alter table public.food_entries add column if not exists group_id text
  check (group_id is null or char_length(group_id) between 4 and 64);
alter table public.food_entries add column if not exists group_name text
  check (group_name is null or char_length(group_name) between 1 and 200);
create index if not exists food_entries_group on public.food_entries (user_id, group_id) where group_id is not null;
