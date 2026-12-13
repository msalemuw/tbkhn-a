-- The feed already logs every post a member sees (app_events, event 'post_view': on screen 1 second). This reads it back, so the
-- feed does not start over after a new phone or a reinstall. No new table: one record of what members see, used for data and for the feed.
create index if not exists app_events_user_post_views on public.app_events (user_id, created_at desc)
  where event = 'post_view' and target_type = 'post';

create or replace function public.my_seen_posts(p_limit int default 2000)
returns table (post_id text) language sql stable security definer set search_path = public as $$
  select e.target_id from public.app_events e
  where e.user_id = auth.uid() and e.event = 'post_view' and e.target_type = 'post' and e.target_id is not null
  group by e.target_id
  order by max(e.created_at) desc
  limit least(coalesce(p_limit, 2000), 5000);
$$;
revoke all on function public.my_seen_posts(int) from public;
grant execute on function public.my_seen_posts(int) to authenticated;
