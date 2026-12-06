-- Staff: what members searched for in the recipe screen and nothing matched (event ingredient_search_miss, props.q), most searched first.
-- Counts only people and times, never who. Words that were already added to the lists since (an exact spelling now exists) are left out.
create or replace function public.admin_food_misses(p_days integer default 30)
returns table (sample_text text, searches bigint, members bigint, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select min(e.props->>'q'), count(*), count(distinct e.user_id), max(e.created_at)
      from public.app_events e
     where e.event = 'ingredient_search_miss'
       and e.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
       and char_length(btrim(coalesce(e.props->>'q', ''))) >= 2
       and not exists (select 1 from public.food_ingredient_aliases a where a.status <> 'retired' and a.normalized_key = public.food_key(e.props->>'q'))
     group by public.food_key(e.props->>'q')
     order by count(*) desc, max(e.created_at) desc
     limit 100;
end;
$$;
revoke execute on function public.admin_food_misses(integer) from public, anon;
grant execute on function public.admin_food_misses(integer) to authenticated;
