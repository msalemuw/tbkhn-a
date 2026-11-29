-- A member's score is the likes of their most-liked signature dish in the period (not the total of all their dishes),
-- the same rule as the all-time likes ranking. The community score still follows the competition's score mode.
create or replace function public.competition_member_scores(p_id uuid)
returns table (user_id uuid, community_id uuid, community_name text, score int, likes int)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  per_post as (
    select po.author_id, mm.community_id, po.id as post_id, count(*)::int as n
      from public.posts po
      cross join c
      join public.community_members mm on mm.user_id = po.author_id
      join public.likes l on l.post_id = po.id
     where po.kind = 'signature' and po.removed_at is null
       and po.created_at >= c.starts_at and po.created_at < c.ends_at
       and l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> po.author_id
       and (c.all_communities or mm.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
     group by po.author_id, mm.community_id, po.id
  )
  select pp.author_id, pp.community_id, cm.name, max(pp.n)::int, sum(pp.n)::int
    from per_post pp
    join public.communities cm on cm.id = pp.community_id and cm.status = 'approved' and cm.hidden_at is null
   group by pp.author_id, pp.community_id, cm.name;
$$;
revoke execute on function public.competition_member_scores(uuid) from authenticated, public, anon;

-- Top members: a member's score is counted once (it was added up once per community they belong to), and the
-- community shown is their main area when they have one, else the community where they scored most.
create or replace function public.competition_top_members(p_id uuid, p_limit int default 3)
returns table (user_id uuid, username text, display_name text, avatar_path text, community_id uuid, community_name text, rank int, score int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.competition_member_scores(p_id)),
  best as (
    select distinct on (s.user_id) s.user_id, s.community_id, s.community_name
      from s join public.communities c on c.id = s.community_id
     order by s.user_id, (c.kind = 'area') desc, s.score desc, s.community_name
  ),
  tot as (
    -- the same member scores the same in each of their communities, so take it once
    select s.user_id, max(s.score)::int as score from s group by s.user_id
  ),
  ranked as (
    select t.user_id, t.score, (rank() over (order by t.score desc))::int as rank from tot t
  )
  select r.user_id, p.username, p.display_name, p.avatar_path, b.community_id, b.community_name, r.rank, r.score
    from ranked r
    join best b on b.user_id = r.user_id
    join public.profiles p on p.id = r.user_id
   where r.rank <= greatest(1, least(coalesce(p_limit, 3), 10))
   order by r.rank, p.username
   limit 10;
$$;
revoke all on function public.competition_top_members(uuid, int) from public, anon;
grant execute on function public.competition_top_members(uuid, int) to authenticated;
