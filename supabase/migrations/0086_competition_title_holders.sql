-- Title holders and "tap a ranked member, open the post that wins": competition_best_post gives the signature post that
-- earns a member their score in a competition (the one with the most likes counted in the period; earliest wins a tie).
create or replace function public.competition_best_post(p_id uuid, p_user uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select po.id
    from public.competitions c
    join public.posts po on po.author_id = p_user and po.kind = 'signature' and po.removed_at is null
                        and po.created_at >= c.starts_at and po.created_at < c.ends_at
    join public.likes l on l.post_id = po.id and l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> po.author_id
   where c.id = p_id and c.cancelled_at is null
   group by po.id, po.created_at
   order by count(*) desc, po.created_at, po.id
   limit 1;
$$;
revoke execute on function public.competition_best_post(uuid, uuid) from authenticated, public, anon;

-- Top members now also say which post earns their score.
drop function if exists public.competition_top_members(uuid, int);
create function public.competition_top_members(p_id uuid, p_limit int default 3)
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
   where r.rank <= greatest(1, least(coalesce(p_limit, 3), 10))
   order by r.rank, p.username
   limit 10;
$$;
revoke all on function public.competition_top_members(uuid, int) from public, anon;
grant execute on function public.competition_top_members(uuid, int) to authenticated;

-- Rankings per community: each member row carries the post that earns the score.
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
                                                      'avatar_path', p.avatar_path, 'rank', m.rn, 'score', m.score,
                                                      'post_id', public.competition_best_post(p_id, m.user_id)) order by m.rn)
                     from ms m join public.profiles p on p.id = m.user_id
                    where m.community_id = cm.id and m.rn <= 3), '[]'::jsonb)
    from comms cm
    join st on st.community_id = cm.id
   order by st.rank, cm.name
   limit greatest(1, least(coalesce(p_limit, 20), 50)) offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.competition_community_tops(uuid, text, int, int) from public, anon;
grant execute on function public.competition_community_tops(uuid, text, int, int) to authenticated;

-- Title holders: the member who won each ended competition (newest first), with the winning post. A competition that
-- ended with no likes has no title holder. Read-only, for the swipeable strip on the phone.
create or replace function public.competition_title_holders()
returns table (competition_id uuid, competition_name text, ends_at timestamptz, user_id uuid, username text, display_name text,
               avatar_path text, community_name text, score int, post_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.ends_at, w.user_id, w.username, w.display_name, w.avatar_path, w.community_name, w.score, w.post_id
    from public.competitions c
    cross join lateral (select * from public.competition_top_members(c.id, 1) m where m.score > 0 order by m.rank, m.username limit 1) w
   where c.cancelled_at is null and c.ends_at <= now()
   order by c.ends_at desc
   limit 30;
$$;
revoke all on function public.competition_title_holders() from public, anon;
grant execute on function public.competition_title_holders() to authenticated;
