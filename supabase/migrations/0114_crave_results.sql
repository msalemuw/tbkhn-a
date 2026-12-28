-- Crave results (founder, 2026-12-28): like an Instagram poll, a member who has voted on a dish sees how everyone voted.
-- Only totals per level come back, never who voted, and only to someone who has voted on that dish.
create or replace function public.crave_results(p_post uuid)
returns table (rating smallint, votes integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_min constant integer := 1; -- smallest number of voters before results are shown
begin
  if not exists (select 1 from public.post_crave m where m.post_id = p_post and m.user_id = auth.uid()) then return; end if;
  return query
    select c.rating, count(*)::integer
      from public.post_crave c
     where c.post_id = p_post
       and (select count(*) from public.post_crave a where a.post_id = p_post) >= v_min
     group by c.rating;
end;
$$;
revoke all on function public.crave_results(uuid) from public, anon;
grant execute on function public.crave_results(uuid) to authenticated;

insert into public.app_event_types (name, description) values
  ('crave_results_seen', 'A member who voted saw how everyone voted on a dish (type = post, id = post id)')
on conflict do nothing;
