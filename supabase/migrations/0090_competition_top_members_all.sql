-- Competition Top 3 (founder, 2026-11-29): tapping one of the top 3 opens the winning posts in rank order, and the
-- swipe must run to the last person in the competition, not stop at 3. The list shows 3 (p_limit 3); the swipe asks for all.
-- The cap goes from 10 to 200 people; nothing else changes.
create or replace function public.competition_top_members(p_id uuid, p_limit int default 3)
returns table (user_id uuid, username text, display_name text, avatar_path text, community_id uuid, community_name text, rank int, score int, post_id uuid)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.competition_member_scores(p_id)),
  best as (
    select distinct on (s.user_id) s.user_id, s.community_id, s.community_name
      from s join public.communities c on c.id = s.community_id
     order by s.user_id, (c.kind = 'area') desc, s.score desc, s.community_name
  ),
  tot as (select s.user_id, max(s.score)::int as score from s group by s.user_id),
  ranked as (select t.user_id, t.score, (rank() over (order by t.score desc))::int as rank from tot t)
  select r.user_id, p.username, p.display_name, p.avatar_path, b.community_id, b.community_name, r.rank, r.score,
         public.competition_best_post(p_id, r.user_id)
    from ranked r
    join best b on b.user_id = r.user_id
    join public.profiles p on p.id = r.user_id
   where r.rank <= greatest(1, least(coalesce(p_limit, 3), 200))
   order by r.rank, p.username
   limit 200;
$$;
