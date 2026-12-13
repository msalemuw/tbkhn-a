-- The "Posting" list of a community, in order of likes (founder, 2026-12-13). Same number as the "Most liked" ranking:
-- likes on the cook's best signature post, not counting their own like. Every cook of the community who has posted is included.
create or replace function public.community_cook_likes(p_community uuid)
returns table (cook_id uuid, likes integer)
language sql stable security definer set search_path = '' as $$
  select m.user_id,
         coalesce((select max(pc.n)::int
                     from (select count(*) as n
                             from public.likes l join public.posts po on po.id = l.post_id
                            where po.author_id = m.user_id and po.kind = 'signature' and l.user_id <> po.author_id
                            group by po.id) pc), 0)
    from public.community_members m
   where m.community_id = p_community
     and exists (select 1 from public.communities c where c.id = p_community and c.status = 'approved' and c.hidden_at is null)
     and exists (select 1 from public.posts p where p.author_id = m.user_id and p.kind in ('cooking_today', 'signature'));
$$;
revoke execute on function public.community_cook_likes(uuid) from public;
grant execute on function public.community_cook_likes(uuid) to anon, authenticated;
