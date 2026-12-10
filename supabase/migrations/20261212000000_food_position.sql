-- Where a food sits within its meal on Today, after you drag it into place.
-- Null = not placed yet: shown after placed foods, in the order they were logged.
alter table public.food_entries add column if not exists position integer;
