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
