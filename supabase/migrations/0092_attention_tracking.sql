-- Attention tracking (founder, 2026-12-01: "I am a data company, I need to know everything").
-- Builds on 0078. New: an 'impression' event for everything shown (post, banner, story, dish...) with how long it was on screen,
-- where it was (surface, position in the list, which slide of a carousel) and how many times that member has seen it; a 'click'
-- event; a 'scroll_depth' event; campaigns (the brand's ad on our platform) so every impression and click carries a campaign;
-- an event id so a batch that is re-sent after a lost connection is never counted twice; and a campaign report for the owner
-- that hides any group smaller than 5 members. Nothing here holds names, emails, phone numbers or coordinates.

insert into public.app_event_types (name, description) values
  ('impression', 'Something was on screen (type + id; ms = how long it stayed; surface, position, slide, view_count say where and how often)'),
  ('click', 'A banner or ad was clicked (type + id; the campaign is added by the server)'),
  ('scroll_depth', 'How far down a list the member got when they left it (value = which list; position = deepest item reached; props.total = list length)')
on conflict do nothing;

-- Campaigns: one row per brand ad run on the platform. The brand is plain text for now; it becomes a brand id when the master brand list exists.
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 60),
  brand_name text not null check (char_length(btrim(brand_name)) between 2 and 60),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);
alter table public.campaigns enable row level security;
revoke all on public.campaigns from anon, authenticated;

alter table public.competition_banners add column campaign_id uuid references public.campaigns (id) on delete set null;

alter table public.app_events
  add column surface text check (surface in ('feed', 'pager', 'search', 'profile', 'story', 'banner', 'carousel', 'community', 'saved', 'menu')),
  add column position integer check (position between 0 and 10000),
  add column slide integer check (slide between 0 and 50),
  add column view_count integer check (view_count between 1 and 100000),
  add column campaign_id uuid references public.campaigns (id) on delete set null,
  add column event_uid text check (char_length(event_uid) <= 80);
create unique index app_events_uid on public.app_events (user_id, event_uid) where event_uid is not null;
create index app_events_campaign on public.app_events (campaign_id, created_at desc) where campaign_id is not null;

-- The batch writer, now with the new fields. A banner's campaign is looked up from the banner itself, never trusted from the phone.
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
  insert into public.app_events (user_id, session_id, event, screen, target_type, target_id, value, duration_ms, area, governorate, platform, app_version, props, created_at,
                                 surface, position, slide, view_count, campaign_id, event_uid)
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
         least(now(), coalesce(to_timestamp((e->>'at')::double precision / 1000), now())),
         case when e->>'surface' in ('feed', 'pager', 'search', 'profile', 'story', 'banner', 'carousel', 'community', 'saved', 'menu') then e->>'surface' end,
         case when (e->>'pos') ~ '^[0-9]{1,5}$' and (e->>'pos')::int <= 10000 then (e->>'pos')::int end,
         case when (e->>'slide') ~ '^[0-9]{1,2}$' and (e->>'slide')::int <= 50 then (e->>'slide')::int end,
         case when (e->>'n') ~ '^[0-9]{1,5}$' and (e->>'n')::int between 1 and 100000 then (e->>'n')::int end,
         (select b.campaign_id from public.competition_banners b where e->>'type' = 'competition_banner' and (e->>'id') ~ '^[0-9a-f-]{36}$' and b.id = (e->>'id')::uuid),
         left(e->>'eid', 80)
  from jsonb_array_elements(p_events) e
  where e->>'event' in (select name from public.app_event_types)
  on conflict do nothing;
exception when others then
  -- Tracking must never break the app.
  return;
end;
$$;
revoke all on function public.log_events(jsonb) from public, anon;
grant execute on function public.log_events(jsonb) to authenticated;

-- Owner: create or change a campaign, and attach a banner to it. Both are logged.
create or replace function public.admin_save_campaign(p_id uuid, p_name text, p_brand text, p_status text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_old public.campaigns;
  v_n text := btrim(coalesce(p_name, ''));
  v_b text := btrim(coalesce(p_brand, ''));
begin
  perform public.require_staff(array['owner']);
  if char_length(v_n) not between 3 and 60 then raise exception 'name the campaign (3 to 60 letters)'; end if;
  if char_length(v_b) not between 2 and 60 then raise exception 'name the brand (2 to 60 letters)'; end if;
  if p_status not in ('active', 'paused', 'ended') then raise exception 'choose active, paused or ended'; end if;
  if v_id is null then
    insert into public.campaigns (name, brand_name, status, created_by) values (v_n, v_b, p_status, auth.uid()) returning id into v_id;
    perform public.log_admin_action('campaign_created', 'campaign', v_id::text, null, jsonb_build_object('name', v_n, 'brand', v_b, 'status', p_status));
  else
    select * into v_old from public.campaigns where id = v_id and removed_at is null;
    if v_old.id is null then raise exception 'campaign not found'; end if;
    update public.campaigns set name = v_n, brand_name = v_b, status = p_status, updated_at = now() where id = v_id;
    perform public.log_admin_action('campaign_changed', 'campaign', v_id::text, null,
      jsonb_build_object('from', to_jsonb(v_old), 'to', jsonb_build_object('name', v_n, 'brand', v_b, 'status', p_status)));
  end if;
  return v_id;
end;
$$;
revoke all on function public.admin_save_campaign(uuid, text, text, text) from public, anon;
grant execute on function public.admin_save_campaign(uuid, text, text, text) to authenticated;

create or replace function public.admin_set_banner_campaign(p_banner uuid, p_campaign uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old uuid;
begin
  perform public.require_staff(array['owner']);
  if not exists (select 1 from public.competition_banners where id = p_banner and removed_at is null) then raise exception 'banner not found'; end if;
  if p_campaign is not null and not exists (select 1 from public.campaigns where id = p_campaign and removed_at is null) then raise exception 'campaign not found'; end if;
  select campaign_id into v_old from public.competition_banners where id = p_banner;
  update public.competition_banners set campaign_id = p_campaign, updated_at = now() where id = p_banner;
  perform public.log_admin_action('banner_campaign_set', 'competition_banner', p_banner::text, null, jsonb_build_object('from', v_old, 'to', p_campaign));
end;
$$;
revoke all on function public.admin_set_banner_campaign(uuid, uuid) from public, anon;
grant execute on function public.admin_set_banner_campaign(uuid, uuid) to authenticated;

create or replace function public.admin_campaigns()
returns table (id uuid, name text, brand_name text, status text, created_at timestamptz, banners bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  return query
    select c.id, c.name, c.brand_name, c.status, c.created_at, (select count(*) from public.competition_banners b where b.campaign_id = c.id and b.removed_at is null)
    from public.campaigns c where c.removed_at is null order by c.created_at desc;
end;
$$;
revoke all on function public.admin_campaigns() from public, anon;
grant execute on function public.admin_campaigns() to authenticated;

-- Owner: how a campaign performed, by day and by area. Privacy rule: a row is returned only when at least 5 different members
-- are behind it; smaller groups are left out entirely (so a brand can never pick out a person). area is null on the all-areas rows.
create or replace function public.campaign_report(p_campaign uuid, p_days integer default 30)
returns table (day date, area text, impressions bigint, reach bigint, avg_dwell_ms integer, clicks bigint, repeat_viewers bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  return query
  with ev as (
    select e.* from public.app_events e
    where e.campaign_id = p_campaign and e.user_id is not null
      and e.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
  ), per_member as (
    select (e.created_at at time zone 'Africa/Cairo')::date d, e.area a, e.user_id u,
           count(*) filter (where e.event = 'impression') imp,
           count(*) filter (where e.event = 'click') clk,
           coalesce(sum(e.duration_ms) filter (where e.event = 'impression'), 0) ms
    from ev e group by 1, 2, 3
  ), by_area as (
    select d, a, sum(imp)::bigint impressions, count(*) filter (where imp > 0)::bigint reach,
           case when sum(imp) > 0 then (sum(ms) / sum(imp))::int else 0 end avg_dwell, sum(clk)::bigint clicks,
           count(*) filter (where imp > 1)::bigint repeaters
    from per_member group by d, a
  ), overall as (
    select d, null::text a, sum(imp)::bigint impressions, count(*) filter (where imp > 0)::bigint reach,
           case when sum(imp) > 0 then (sum(ms) / sum(imp))::int else 0 end avg_dwell, sum(clk)::bigint clicks,
           count(*) filter (where imp > 1)::bigint repeaters
    from per_member group by d
  )
  select u.d, u.a, u.impressions, u.reach, u.avg_dwell, u.clicks, u.repeaters
  from (select * from by_area union all select * from overall) u
  where u.reach >= 5
  order by u.d desc, u.a nulls first;
end;
$$;
revoke all on function public.campaign_report(uuid, integer) from public, anon;
grant execute on function public.campaign_report(uuid, integer) to authenticated;
