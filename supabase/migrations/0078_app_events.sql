-- Click and drop-off data (where, when, what stopped them). The app sends batches through log_events(); nobody can read or
-- write the table directly. The owner reads totals through admin_events_summary(). Location is only the member's area and
-- governorate (copied from their profile on the server), never coordinates. Nothing here holds names, emails or phone numbers.
-- Account deletion keeps the rows with user_id empty (combined statistics that identify nobody), as the Privacy policy says.

-- The allowed event names: a clean, fixed vocabulary so every count groups the same way.
create table public.app_event_types (
  name text primary key,
  description text not null
);
alter table public.app_event_types enable row level security;
revoke all on public.app_event_types from anon, authenticated;

insert into public.app_event_types (name, description) values
  ('app_open', 'The app came to the front'),
  ('app_background', 'The app was left (screen = the last screen seen: where they stopped)'),
  ('screen_view', 'A screen opened'),
  ('screen_leave', 'A screen closed (duration_ms = time on it)'),
  ('post_view', 'A post was on screen for about a second'),
  ('post_open', 'A post was opened full screen'),
  ('like', 'Liked a post'),
  ('unlike', 'Removed a like'),
  ('save', 'Saved a post'),
  ('unsave', 'Removed a save'),
  ('share', 'Opened the share sheet'),
  ('recipe_open', 'Opened a recipe'),
  ('follow', 'Followed a cook'),
  ('unfollow', 'Unfollowed a cook'),
  ('search', 'Searched the feed (value = the words, lower case)'),
  ('filter_change', 'Changed the feed filter (value = which)'),
  ('order_placed', 'Sent an order request'),
  ('compose_start', 'Started writing a post, story or menu dish (value = which)'),
  ('compose_posted', 'Finished posting (value = which)'),
  ('compose_abandon', 'Left the post screen without posting (value = which)'),
  ('tap', 'A named button was tapped (value = its name)'),
  ('error', 'Something failed (value = short code, props = detail)');

create table public.app_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  session_id text not null check (char_length(session_id) <= 60),
  event text not null references public.app_event_types (name),
  screen text check (char_length(screen) <= 80),
  target_type text check (char_length(target_type) <= 30),
  target_id text check (char_length(target_id) <= 60),
  value text check (char_length(value) <= 80),
  duration_ms integer check (duration_ms >= 0 and duration_ms <= 86400000),
  area text,
  governorate text,
  platform text check (char_length(platform) <= 20),
  app_version text check (char_length(app_version) <= 20),
  props jsonb not null default '{}' check (pg_column_size(props) <= 1024)
);
create index app_events_time on public.app_events (created_at desc);
create index app_events_event on public.app_events (event, created_at desc);
create index app_events_target on public.app_events (target_type, target_id);
alter table public.app_events enable row level security;
revoke all on public.app_events from anon, authenticated;

-- The app's batch writer: at most 50 events, unknown names dropped, text cut to its size, area copied from the member's profile.
create or replace function public.log_events(p_events jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  a text;
  g text;
begin
  if me is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 50 then return; end if;
  select area, governorate into a, g from public.profiles where id = me;
  insert into public.app_events (user_id, session_id, event, screen, target_type, target_id, value, duration_ms, area, governorate, platform, app_version, props, created_at)
  select me,
         left(coalesce(e->>'session', 'none'), 60),
         e->>'event',
         left(e->>'screen', 80),
         left(e->>'type', 30),
         left(e->>'id', 60),
         left(e->>'value', 80),
         least(greatest(coalesce((e->>'ms')::int, 0), 0), 86400000),
         a, g,
         left(e->>'platform', 20),
         left(e->>'version', 20),
         case when jsonb_typeof(e->'props') = 'object' and pg_column_size(e->'props') <= 1024 then e->'props' else '{}'::jsonb end,
         least(now(), coalesce(to_timestamp((e->>'at')::double precision / 1000), now()))
  from jsonb_array_elements(p_events) e
  where e->>'event' in (select name from public.app_event_types)
  ;
exception when others then
  -- Tracking must never break the app.
  return;
end;
$$;
revoke all on function public.log_events(jsonb) from public, anon;
grant execute on function public.log_events(jsonb) to authenticated;

-- Owner-only totals (never raw rows): events and distinct members per day, event, screen and area.
create or replace function public.admin_events_summary(p_days integer default 7)
returns table (day date, event text, screen text, area text, events bigint, members bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  return query
    select (e.created_at at time zone 'Africa/Cairo')::date, e.event, e.screen, e.area, count(*), count(distinct e.user_id)
    from public.app_events e
    where e.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 90)))
    group by 1, 2, 3, 4
    order by 1 desc, 5 desc;
end;
$$;
revoke all on function public.admin_events_summary(integer) from public, anon;
grant execute on function public.admin_events_summary(integer) to authenticated;
