-- "What do you love to eat?": an optional picker shown from "Complete your profile". A fixed list (one key per food, English and
-- Arabic label) so every member's answer groups the same way, and a table of each member's picks. A member sees and changes only
-- their own picks. profiles.tastes_done_at marks that the picker was seen (saved or skipped); empty means "not asked yet".

create table public.food_tastes (
  key text primary key check (key ~ '^[a-z_]{2,30}$'),
  label_en text not null,
  label_ar text not null,
  emoji text not null,
  sort integer not null
);
alter table public.food_tastes enable row level security;
create policy "food tastes readable" on public.food_tastes for select using (true);
grant select on public.food_tastes to anon, authenticated;

create table public.member_tastes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  taste_key text not null references public.food_tastes (key),
  created_at timestamptz not null default now(),
  primary key (user_id, taste_key)
);
create index member_tastes_key on public.member_tastes (taste_key);
alter table public.member_tastes enable row level security;
create policy "own tastes read" on public.member_tastes for select to authenticated using (user_id = auth.uid());
create policy "own tastes add" on public.member_tastes for insert to authenticated with check (user_id = auth.uid());
create policy "own tastes remove" on public.member_tastes for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.member_tastes to authenticated;

alter table public.profiles add column if not exists tastes_done_at timestamptz;
grant update (tastes_done_at) on public.profiles to authenticated;

insert into public.food_tastes (key, label_en, label_ar, emoji, sort) values
  ('egyptian', 'Egyptian home food', 'أكل بيتي مصري', '🥘', 1),
  ('koshary', 'Koshary', 'كشري', '🍜', 2),
  ('grills', 'Grills', 'مشويات', '🍖', 3),
  ('chicken', 'Chicken', 'فراخ', '🍗', 4),
  ('seafood', 'Seafood', 'مأكولات بحرية', '🐟', 5),
  ('rice_dishes', 'Rice dishes', 'أرز', '🍚', 6),
  ('mahshi', 'Mahshi and stuffed', 'محشي', '🫑', 7),
  ('soups', 'Soups', 'شوربة', '🍲', 8),
  ('pasta', 'Pasta', 'مكرونة', '🍝', 9),
  ('pizza', 'Pizza', 'بيتزا', '🍕', 10),
  ('burgers', 'Burgers', 'برجر', '🍔', 11),
  ('street_food', 'Street food', 'أكل شارع', '🌯', 12),
  ('levantine', 'Levantine', 'شامي', '🧆', 13),
  ('asian', 'Asian', 'آسيوي', '🥢', 14),
  ('sushi', 'Sushi', 'سوشي', '🍣', 15),
  ('mexican', 'Mexican', 'مكسيكي', '🌮', 16),
  ('indian', 'Indian', 'هندي', '🍛', 17),
  ('breakfast', 'Breakfast', 'فطار', '🍳', 18),
  ('baking', 'Baking and pastries', 'مخبوزات', '🥐', 19),
  ('oriental_sweets', 'Oriental sweets', 'حلويات شرقية', '🍯', 20),
  ('desserts', 'Desserts and cakes', 'حلويات وكيك', '🍰', 21),
  ('salads', 'Salads', 'سلطات', '🥗', 22),
  ('healthy', 'Healthy and light', 'صحي وخفيف', '🥦', 23),
  ('meal_prep', 'Meal prep', 'تحضير وجبات', '🍱', 24),
  ('kids', 'Kids meals', 'وجبات أطفال', '🧒', 25),
  ('drinks', 'Coffee and drinks', 'قهوة ومشروبات', '☕', 26)
on conflict (key) do nothing;

insert into public.app_event_types (name, description) values
  ('tastes_saved', 'The food picker was finished (value = how many foods were picked; 0 = skipped)')
on conflict do nothing;
