-- Brand insights: a read-only view for brand meetings, built only from what the app already records (screens, posts seen, likes,
-- saves, shares, searches, sponsor banner views and clicks, competition scoring). Nothing is invented and nothing is changed.
-- Rules built into the numbers: group totals only; any group of fewer than 5 people is hidden (counted, never shown); no names,
-- no exact location (area names only), no personal data; search words containing digits or "@" are never shown.
-- Owner only. Each time the view is opened it is written to the action log.

create or replace function public.brand_insights_data(p_days integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d int := greatest(1, least(coalesce(p_days, 30), 90));
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 90)));
  k constant int := 5;
  v_totals jsonb; v_areas jsonb; v_areas_hidden int; v_comm jsonb; v_comm_hidden int; v_search jsonb; v_dishes jsonb;
  v_banners jsonb; v_daily jsonb; v_weekly jsonb; v_comps jsonb;
begin
  select jsonb_build_object(
    'members', (select count(*) from public.profiles),
    'active_members', (select count(distinct user_id) from public.app_events where created_at >= since and user_id is not null),
    'events', (select count(*) from public.app_events where created_at >= since),
    'first_event', (select min(created_at) from public.app_events))
    into v_totals;

  -- Engagement by area (the member's own area; events are counted where the member was signed in).
  with a as (
    select coalesce(c.name, nullif(btrim(e.area), '')) as area,
           count(*) filter (where e.event = 'screen_view') as screens,
           count(*) filter (where e.event = 'post_view') as post_views,
           count(*) filter (where e.event = 'like') as likes,
           count(*) filter (where e.event = 'save') as saves,
           count(*) filter (where e.event = 'share') as shares,
           count(distinct e.user_id) as members
      from public.app_events e left join public.communities c on c.id = e.area_id
     where e.created_at >= since and e.user_id is not null and coalesce(c.name, nullif(btrim(e.area), '')) is not null
     group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('area', area, 'members', members, 'screens', screens, 'post_views', post_views, 'likes', likes, 'saves', saves, 'shares', shares) order by post_views desc, area) filter (where members >= k), '[]'::jsonb),
         count(*) filter (where members < k)
    into v_areas, v_areas_hidden from a;

  -- Engagement by community: what its members posted, and the likes and saves those posts received (never a member's own).
  with po as (
    select p.id, p.author_id, unnest(p.community_ids) as community_id
      from public.posts p where p.removed_at is null and p.kind = 'signature' and p.created_at >= since and cardinality(p.community_ids) > 0),
  lk as (select po.community_id, l.user_id from po join public.likes l on l.post_id = po.id where l.created_at >= since and l.user_id <> po.author_id),
  sv as (select po.community_id, s.user_id from po join public.saved_posts s on s.post_id = po.id where s.created_at >= since and s.user_id <> po.author_id),
  sh as (select po.community_id, count(*) n from po join public.app_events e on e.event = 'share' and e.target_type = 'post' and e.target_id = po.id::text and e.created_at >= since group by po.community_id),
  g as (
    select cm.id, cm.name,
           (select count(*) from public.community_members m where m.community_id = cm.id) as members,
           (select count(*) from po where po.community_id = cm.id) as posts,
           (select count(*) from lk where lk.community_id = cm.id) as likes,
           (select count(*) from sv where sv.community_id = cm.id) as saves,
           coalesce((select n from sh where sh.community_id = cm.id), 0) as shares,
           (select count(distinct u) from (select user_id u from lk where lk.community_id = cm.id union select user_id from sv where sv.community_id = cm.id) x) as people
      from public.communities cm where cm.status = 'approved' and cm.hidden_at is null)
  select coalesce(jsonb_agg(jsonb_build_object('community', name, 'members', members, 'posts', posts, 'likes', likes, 'saves', saves, 'shares', shares, 'people', people) order by likes desc, name) filter (where people >= k), '[]'::jsonb),
         count(*) filter (where people < k and (posts > 0 or members > 0))
    into v_comm, v_comm_hidden from g;

  -- Top searches in the feed: only words searched by 5 or more different members.
  select coalesce(jsonb_agg(jsonb_build_object('q', q, 'searches', n, 'members', m) order by n desc, q), '[]'::jsonb) into v_search from (
    select lower(btrim(e.value)) q, count(*) n, count(distinct e.user_id) m
      from public.app_events e
     where e.event = 'search' and e.created_at >= since and e.target_type is null and e.user_id is not null
       and char_length(btrim(coalesce(e.value, ''))) between 2 and 40 and e.value !~ '[0-9@]'
     group by 1 having count(distinct e.user_id) >= k order by 2 desc, 1 limit 15) t;

  -- Most saved dishes: the dish name as the cook typed it (not matched to a master list yet), only if 5 or more members saved it.
  select coalesce(jsonb_agg(jsonb_build_object('dish', dish, 'saves', n, 'members', m) order by n desc, dish), '[]'::jsonb) into v_dishes from (
    select lower(btrim(po.dish_name)) dish, count(*) n, count(distinct s.user_id) m
      from public.saved_posts s join public.posts po on po.id = s.post_id
     where s.created_at >= since and po.removed_at is null and nullif(btrim(coalesce(po.dish_name, '')), '') is not null
     group by 1 having count(distinct s.user_id) >= k order by 2 desc, 1 limit 15) t;

  -- Sponsor banners on the Competition screen: views and clicks (a number is shown only if 5 or more members saw it).
  select coalesce(jsonb_agg(jsonb_build_object('sponsor', title, 'viewers', case when viewers >= k then viewers end, 'views', case when viewers >= k then views end,
    'clicks', case when viewers >= k then clicks end, 'under5', viewers < k) order by title), '[]'::jsonb) into v_banners from (
    select b.title, b.id,
           count(*) filter (where e.event = 'banner_view') views,
           count(distinct e.user_id) filter (where e.event = 'banner_view') viewers,
           count(*) filter (where e.event = 'click') clicks
      from public.competition_banners b
      left join public.app_events e on e.target_type = 'competition_banner' and e.target_id = b.id::text and e.created_at >= since and e.event in ('banner_view', 'click')
     where b.removed_at is null and b.kind = 'sponsor' group by b.id, b.title) t;

  -- Trend: per day and per week (Cairo time). A day or week with fewer than 5 active members shows no numbers.
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'members', case when members >= k then members end, 'screens', case when members >= k then screens end,
    'post_views', case when members >= k then post_views end, 'likes', case when members >= k then likes end) order by day), '[]'::jsonb) into v_daily from (
    select s.ts::date as day, count(distinct e.user_id) members,
           count(*) filter (where e.event = 'screen_view') screens, count(*) filter (where e.event = 'post_view') post_views, count(*) filter (where e.event = 'like') likes
      from generate_series(((now() at time zone 'Africa/Cairo')::date - (d - 1))::timestamp, (now() at time zone 'Africa/Cairo')::date::timestamp, interval '1 day') s(ts)
      left join public.app_events e on (e.created_at at time zone 'Africa/Cairo')::date = s.ts::date and e.created_at >= since and e.user_id is not null
     group by s.ts) t;
  select coalesce(jsonb_agg(jsonb_build_object('week', week, 'members', case when members >= k then members end, 'screens', case when members >= k then screens end,
    'post_views', case when members >= k then post_views end, 'likes', case when members >= k then likes end) order by week), '[]'::jsonb) into v_weekly from (
    select date_trunc('week', e.created_at at time zone 'Africa/Cairo')::date week, count(distinct e.user_id) members,
           count(*) filter (where e.event = 'screen_view') screens, count(*) filter (where e.event = 'post_view') post_views, count(*) filter (where e.event = 'like') likes
      from public.app_events e where e.created_at >= since and e.user_id is not null group by 1) t;

  -- Competition rounds: who took part (authors of counted posts and the members who liked them). Under 5 people shows no numbers.
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'starts', starts_at, 'ends', ends_at, 'communities', communities,
    'people', case when people >= k then people end, 'posts', case when people >= k then posts end, 'likes', case when people >= k then likes end,
    'under5', people < k) order by starts_at desc), '[]'::jsonb) into v_comps from (
    select c.id, c.name, c.starts_at, c.ends_at,
           (select count(*) from public.competition_standings(c.id)) as communities,
           x.posts, x.likes, x.people
      from public.competitions c
      cross join lateral (
        with pp as (
          select po.id, po.author_id from public.posts po
           where po.kind = 'signature' and po.removed_at is null and po.created_at >= c.starts_at and po.created_at < c.ends_at
             and exists (select 1 from public.community_members mm where mm.user_id = po.author_id
                          and (c.all_communities or mm.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id)))
             and not exists (select 1 from public.ranking_exclusions rx where rx.user_id = po.author_id)),
        lk as (select l.user_id from pp join public.likes l on l.post_id = pp.id where l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> pp.author_id)
        select (select count(*) from pp) posts, (select count(*) from lk) likes,
               (select count(distinct u) from (select author_id u from pp union select user_id from lk) z) people) x
     where c.cancelled_at is null and c.starts_at <= now()) t;

  return jsonb_build_object('window_days', d, 'min_group', k, 'generated_at', now(), 'totals', v_totals,
    'areas', jsonb_build_object('rows', v_areas, 'hidden', v_areas_hidden),
    'communities', jsonb_build_object('rows', v_comm, 'hidden', v_comm_hidden),
    'searches', v_search, 'dishes', v_dishes, 'banners', v_banners, 'daily', v_daily, 'weekly', v_weekly, 'competitions', v_comps);
end;
$$;
revoke all on function public.brand_insights_data(integer) from public, anon, authenticated;

-- Owner: open the view (written to the action log).
create or replace function public.admin_brand_insights(p_days integer default 30)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.require_staff(array['owner']);
  r := public.brand_insights_data(p_days);
  perform public.log_admin_action('brand_insights_viewed', 'brand_insights', 'window', null, jsonb_build_object('days', greatest(1, least(coalesce(p_days, 30), 90))));
  return r;
end;
$$;
revoke execute on function public.admin_brand_insights(integer) from public, anon;
grant execute on function public.admin_brand_insights(integer) to authenticated;
