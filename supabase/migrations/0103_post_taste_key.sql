-- Optional "food type" on a post: one key from the same fixed list as the food-taste picker (food_tastes).
-- A fixed list keeps the answer clean, so posts can be counted and grouped by food type later.
alter table public.posts add column if not exists taste_key text references public.food_tastes (key);
create index if not exists posts_taste_key_idx on public.posts (taste_key) where taste_key is not null;
