-- Pantry categories: each food sits in one category (null = worked out from its name:
-- Foods, Drinks or Snacks), and each person keeps their own list of categories in order.
alter table public.pantry_items add column if not exists category text;

do $$
begin
  alter table public.pantry_items
    add constraint pantry_items_category_len check (category is null or char_length(category) between 1 and 40);
exception when duplicate_object then null;
end $$;

-- Null = the standard Foods / Drinks / Snacks.
alter table public.profiles add column if not exists pantry_categories text[];

do $$
begin
  alter table public.profiles
    add constraint profiles_pantry_categories_size check (
      pantry_categories is null
      or (cardinality(pantry_categories) between 1 and 30 and char_length(array_to_string(pantry_categories, '')) <= 1200)
    );
exception when duplicate_object then null;
end $$;
