-- Share your diary from a date: an invite says from when the person may see your diary (null:
-- everything), and the link it makes keeps that date. The `coach` function never returns food,
-- training, weight or plans from before it. The owner can change it later.
alter table public.coach_invites add column if not exists visible_from date;
alter table public.coach_links add column if not exists visible_from date;
