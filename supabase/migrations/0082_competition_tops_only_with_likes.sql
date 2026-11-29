-- Competition scoring follows the same rule as the all-time ranking: a member's signature posts count for
-- every community the member belongs to (community_members). Before, it used the post's own community
-- column, which is empty on every post (Nearby), so nothing scored.

create or replace function public.competition_standings(p_id uuid)
returns table (community_id uuid, community_name text, rank int, score int, likes int, posts int)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  per_post as (
    select mm.community_id, po.id as post_id, count(*)::int as n
      from public.posts po
      cross join c
      join public.community_members mm on mm.user_id = po.author_id
      join public.likes l on l.post_id = po.id
     where po.kind = 'signature' and po.removed_at is null
       and po.created_at >= c.starts_at and po.created_at < c.ends_at
       and l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> po.author_id
       and (c.all_communities or mm.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
     group by mm.community_id, po.id
  ),
  per_community as (
    select pp.community_id, sum(pp.n)::int as likes, max(pp.n)::int as best, count(*)::int as posts
      from per_post pp group by pp.community_id
  )
  select x.community_id, cm.name, (rank() over (order by x.score desc))::int, x.score, x.likes, x.posts
    from (select pc.community_id, pc.likes, pc.posts, case when (select score_mode from c) = 'best_post' then pc.best else pc.likes end as score from per_community pc) x
    join public.communities cm on cm.id = x.community_id and cm.status = 'approved' and cm.hidden_at is null
   order by x.score desc, cm.name
   limit 200;
$$;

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
  select pp.author_id, pp.community_id, cm.name,
         (case when (select score_mode from c) = 'best_post' then max(pp.n) else sum(pp.n) end)::int,
         sum(pp.n)::int
    from per_post pp
    join public.communities cm on cm.id = pp.community_id and cm.status = 'approved' and cm.hidden_at is null
   group by pp.author_id, pp.community_id, cm.name;
$$;
revoke execute on function public.competition_member_scores(uuid) from authenticated, public, anon;

-- Rankings per community: a community with no likes in the competition window is not listed
-- (it used to appear at the bottom with a score of 0). Order: the viewer's own communities first,
-- then the rest by most likes (the competition rank).
create or replace function public.competition_community_tops(p_id uuid, p_query text default null, p_limit int default 20, p_offset int default 0)
returns table (community_id uuid, community_name text, rank int, score int, top jsonb)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  comms as (
    select cm.id, cm.name
      from public.communities cm, c
     where cm.status = 'approved' and cm.hidden_at is null
       and (c.all_communities or cm.id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and (nullif(btrim(coalesce(p_query, '')), '') is null
            or cm.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ),
  st as (select * from public.competition_standings(p_id) where score > 0),
  ms as (
    select m.*, (row_number() over (partition by m.community_id order by m.score desc, m.user_id))::int as rn
      from public.competition_member_scores(p_id) m
  )
  select cm.id, cm.name, st.rank, st.score,
         coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'username', p.username, 'display_name', p.display_name,
                                                      'avatar_path', p.avatar_path, 'rank', m.rn, 'score', m.score) order by m.rn)
                     from ms m join public.profiles p on p.id = m.user_id
                    where m.community_id = cm.id and m.rn <= 3), '[]'::jsonb)
    from comms cm
    join st on st.community_id = cm.id
   order by (exists (select 1 from public.community_members mm where mm.user_id = auth.uid() and mm.community_id = cm.id)) desc, st.rank, cm.name
   limit greatest(1, least(coalesce(p_limit, 20), 50)) offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.competition_community_tops(uuid, text, int, int) from public, anon;
grant execute on function public.competition_community_tops(uuid, text, int, int) to authenticated;

-- The hero total counts each like once (a member who belongs to several communities scores in each, but one like is one like).
create or replace function public.current_competition()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with pick as (
    select c.*, case when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end as state
      from public.competitions c
     where c.cancelled_at is null and c.ends_at > now() - interval '14 days'
     order by case when now() >= c.starts_at and now() < c.ends_at then 0 when now() < c.starts_at then 1 else 2 end,
              case when now() < c.starts_at then c.starts_at end asc, c.ends_at desc
     limit 1
  )
  select jsonb_build_object('id', p.id, 'name', p.name, 'starts_at', p.starts_at, 'ends_at', p.ends_at, 'state', p.state,
                            'score_mode', p.score_mode, 'all_communities', p.all_communities, 'now', now(),
                            'likes', (select count(*) from public.likes l join public.posts po on po.id = l.post_id
                                       where po.kind = 'signature' and po.removed_at is null
                                         and po.created_at >= p.starts_at and po.created_at < p.ends_at
                                         and l.created_at >= p.starts_at and l.created_at < p.ends_at and l.user_id <> po.author_id
                                         and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
                                         and exists (select 1 from public.community_members mm
                                                      where mm.user_id = po.author_id
                                                        and (p.all_communities or mm.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = p.id)))),
                            'communities_scoring', coalesce((select count(*) from public.competition_standings(p.id) s), 0),
                            'banners', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'title', b.title, 'body', b.body,
                                                                                     'link_url', b.link_url, 'image_path', b.image_path) order by b.position, b.created_at)
                                                   from public.competition_banners b where b.competition_id = p.id and b.removed_at is null and b.active), '[]'::jsonb))
    from pick p;
$$;

revoke all on function public.current_competition() from public, anon;
grant execute on function public.current_competition() to authenticated;
