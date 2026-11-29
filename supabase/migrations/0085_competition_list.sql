-- The competitions people can look at: upcoming, running and ended ones that were not cancelled, newest first,
-- with the winning community of an ended one. Read-only, for the phone's Upcoming / Old competitions lists.
create or replace function public.competition_list()
returns table (id uuid, name text, starts_at timestamptz, ends_at timestamptz, state text, winner text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.starts_at, c.ends_at,
         case when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end,
         case when now() >= c.ends_at
              then (select s.community_name from public.competition_standings(c.id) s where s.rank = 1 order by s.community_name limit 1)
         end
    from public.competitions c
   where c.cancelled_at is null
   order by c.starts_at desc
   limit 50;
$$;
revoke all on function public.competition_list() from public, anon;
grant execute on function public.competition_list() to authenticated;
