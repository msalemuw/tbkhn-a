-- Food picker with photos: the 26 foods become 15 photo categories. Members who already picked keep a matching pick:
-- old keys are mapped to the new ones, then the old rows are removed. Kids meals and meal prep have no match and are dropped.

insert into public.food_tastes (key, label_en, label_ar, emoji, sort) values
  ('egyptian', 'Egyptian food', 'أكل مصري', '🥘', 1),
  ('grills', 'Grills', 'مشويات', '🍖', 2),
  ('seafood', 'Seafood', 'مأكولات بحرية', '🐟', 3),
  ('soups', 'Soups', 'شوربة', '🍲', 4),
  ('levantine', 'Levantine', 'شامي', '🧆', 5),
  ('pasta_pizza', 'Pasta and pizza', 'مكرونة وبيتزا', '🍕', 6),
  ('burgers', 'Burgers', 'برجر', '🍔', 7),
  ('asian', 'Asian', 'آسيوي', '🥢', 8),
  ('mexican', 'Mexican', 'مكسيكي', '🌮', 9),
  ('indian', 'Indian', 'هندي', '🍛', 10),
  ('breakfast', 'Breakfast', 'فطار', '🍳', 11),
  ('oriental_sweets', 'Oriental sweets', 'حلويات شرقية', '🍯', 12),
  ('desserts', 'Cakes and desserts', 'كيك وحلويات', '🍰', 13),
  ('healthy', 'Healthy and salads', 'صحي وسلطات', '🥗', 14),
  ('drinks', 'Coffee and juice', 'قهوة وعصائر', '☕', 15)
on conflict (key) do update set label_en = excluded.label_en, label_ar = excluded.label_ar, emoji = excluded.emoji, sort = excluded.sort;

insert into public.member_tastes (user_id, taste_key)
select distinct m.user_id,
  case m.taste_key
    when 'koshary' then 'egyptian' when 'chicken' then 'egyptian' when 'rice_dishes' then 'egyptian'
    when 'mahshi' then 'egyptian' when 'street_food' then 'egyptian'
    when 'pasta' then 'pasta_pizza' when 'pizza' then 'pasta_pizza'
    when 'sushi' then 'asian'
    when 'baking' then 'desserts'
    when 'salads' then 'healthy'
  end
from public.member_tastes m
where m.taste_key in ('koshary', 'chicken', 'rice_dishes', 'mahshi', 'street_food', 'pasta', 'pizza', 'sushi', 'baking', 'salads')
on conflict do nothing;

delete from public.member_tastes where taste_key in ('koshary', 'chicken', 'rice_dishes', 'mahshi', 'street_food', 'pasta', 'pizza', 'sushi', 'baking', 'salads', 'meal_prep', 'kids');
delete from public.food_tastes where key in ('koshary', 'chicken', 'rice_dishes', 'mahshi', 'street_food', 'pasta', 'pizza', 'sushi', 'baking', 'salads', 'meal_prep', 'kids');
