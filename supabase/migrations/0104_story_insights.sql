-- Story insights for the story's owner (founder, 2026-12-13: "I want the same features as Instagram"):
-- who looked at the story, how many times, for how long, and who liked it. Only the author of a live story can call it,
-- and their own looks are not counted. Built on the 'impression' events already recorded (0092).
create or replace function public.story_insights(p_post uuid)
returns table (viewer_id uuid, display_name text, username text, avatar_path text, looks integer, watched_ms bigint, liked boolean, last_seen timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.avatar_path,
         count(e.id)::int,
         coalesce(sum(e.duration_ms), 0)::bigint,
         exists (select 1 from public.likes l where l.post_id = po.id and l.user_id = p.id),
         max(e.created_at)
  from public.posts po
  join public.app_events e on e.event = 'impression' and e.target_id = po.id::text and e.target_type in ('story', 'cooking_today') and e.user_id is not null and e.user_id <> po.author_id
  join public.profiles p on p.id = e.user_id
  where po.id = p_post and po.author_id = auth.uid() and po.kind in ('story', 'cooking_today')
  group by p.id, p.display_name, p.username, p.avatar_path, po.id
  order by max(e.created_at) desc
  limit 500;
$$;
revoke all on function public.story_insights(uuid) from public, anon;
grant execute on function public.story_insights(uuid) to authenticated;
