-- The top members of the whole app, not tied to any competition (shown on the Competition tab while no competition is running):
-- a member's score is the likes of their single most-liked signature dish, all time, never counting their own like,
-- removed posts or members on the ranking exclusion list. Same rule as the all-time likes ranking (0047). The earliest dish
-- wins a tie between two dishes of one member. Members with the same score share a rank.
create or replace function public.app_top_members(p_limit int default 3)
returns table (user_id uuid, username text, display_name text, avatar_path text, area text, rank int, score int, post_id uuid)
language sql stable security definer set search_path = '' as $$
  with per_post as (
    select po.author_id, po.id as post_id, po.created_at, count(*)::int as n
      from public.posts po
      join public.likes l on l.post_id = po.id and l.user_id <> po.author_id
     where po.kind = 'signature' and po.removed_at is null
       and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
     group by po.author_id, po.id, po.created_at
  ),
  best as (
    select distinct on (pp.author_id) pp.author_id, pp.post_id, pp.n
      from per_post pp order by pp.author_id, pp.n desc, pp.created_at, pp.post_id
  ),
  ranked as (select b.*, (rank() over (order by b.n desc))::int as rnk from best b)
  select r.author_id, p.username, p.display_name, p.avatar_path, p.area, r.rnk, r.n, r.post_id
    from ranked r
    join public.profiles p on p.id = r.author_id
   where r.rnk <= greatest(1, least(coalesce(p_limit, 3), 50))
   order by r.rnk, p.username
   limit 50;
$$;
revoke all on function public.app_top_members(int) from public, anon;
grant execute on function public.app_top_members(int) to authenticated;
