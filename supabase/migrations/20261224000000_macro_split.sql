-- Macro targets: 'fuel' (protein by body weight, fat from rest-day calories, carbs fill the rest,
-- so training days add carbs) or 'split' (fixed percentages of each day's calories, so protein
-- and fat rise on training days too).
alter table public.profiles add column if not exists macro_mode text not null default 'fuel';
alter table public.profiles add column if not exists split_protein_pct smallint not null default 30;
alter table public.profiles add column if not exists split_carbs_pct smallint not null default 40;
alter table public.profiles add column if not exists split_fat_pct smallint not null default 30;

do $$ begin
  alter table public.profiles add constraint profiles_macro_mode_check check (macro_mode in ('fuel', 'split'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.profiles add constraint profiles_macro_split_check check (
    split_protein_pct between 10 and 60
    and split_carbs_pct between 5 and 70
    and split_fat_pct between 10 and 60
    and split_protein_pct + split_carbs_pct + split_fat_pct = 100
  );
exception when duplicate_object then null; end $$;
