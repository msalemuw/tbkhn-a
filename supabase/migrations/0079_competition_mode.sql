-- Competition mode (founder, 2026-11-29). The Menu tab has three modes set by staff: on (as now), off, and competition.
-- A competition has a name, a start and an end, and the communities taking part (all of them for Ramadan). Only signature posts
-- made inside the window count, and only likes given inside the window. The all-time "most likes" top-3 ranking is a separate
-- thing (community_ranking) and is not changed here. Windows of two competitions cannot overlap, so a post never counts twice.
-- Every create, edit and cancel is written to the admin log. Nothing here is readable directly: the app reads two functions.

-- 1) The three-way Menu switch. "menu_enabled" stays and is kept in step (true only for mode 'on'), so every existing server rule
--    for "menu off" (no new dishes, no new orders) keeps working exactly as before in competition mode too.
alter table public.app_controls drop constraint app_controls_key_check;
alter table public.app_controls add constraint app_controls_key_check check (key in
  ('ordering_enabled', 'posting_enabled', 'maintenance', 'maintenance_message', 'min_app_version', 'menu_enabled', 'menu_message',
   'pay_through_app', 'app_instapay', 'app_instapay_link', 'menu_mode'));
insert into public.app_controls (key, value)
  select 'menu_mode', case when coalesce((select (value)::text = 'true' from public.app_controls where key = 'menu_enabled'), true) then '"on"'::jsonb else '"off"'::jsonb end
  on conflict (key) do nothing;

create or replace function public.app_status()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maintenance', coalesce((select (value)::text = 'true' from public.app_controls where key = 'maintenance'), false),
    'maintenance_message', (select value #>> '{}' from public.app_controls where key = 'maintenance_message'),
    'min_app_version', coalesce((select value #>> '{}' from public.app_controls where key = 'min_app_version'), ''),
    'ordering_enabled', public.control_on('ordering_enabled'),
    'posting_enabled', public.control_on('posting_enabled'),
    'menu_enabled', public.control_on('menu_enabled'),
    'menu_mode', coalesce((select value #>> '{}' from public.app_controls where key = 'menu_mode'), case when public.control_on('menu_enabled') then 'on' else 'off' end),
    'menu_message', (select value #>> '{}' from public.app_controls where key = 'menu_message'),
    'pay_through_app', public.pay_through_app_on());
$$;

create or replace function public.admin_set_control(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_ended int := 0;
begin
  if p_key in ('ordering_enabled', 'posting_enabled', 'menu_enabled') then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
  elsif p_key = 'menu_mode' then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') not in ('on', 'off', 'competition') then raise exception 'choose on, off or competition'; end if;
  elsif p_key = 'menu_message' then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) not between 3 and 300 then raise exception 'write a message of 3 to 300 letters'; end if;
  elsif p_key = 'maintenance' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
  elsif p_key = 'maintenance_message' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) not between 3 and 300 then raise exception 'write a message of 3 to 300 letters'; end if;
  elsif p_key = 'min_app_version' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^([0-9]+(\.[0-9]+){0,2})?$' then raise exception 'use a version like 1.0.2, or leave it empty'; end if;
  elsif p_key = 'pay_through_app' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
    if p_value = 'true'::jsonb and char_length(btrim(coalesce((select value #>> '{}' from public.app_controls where key = 'app_instapay'), ''))) < 3 then
      raise exception 'add tabkheen A''s InstaPay address first';
    end if;
  elsif p_key = 'app_instapay' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) > 60
       or (char_length(btrim(p_value #>> '{}')) between 1 and 2) then
      raise exception 'write the InstaPay address (3 to 60 letters), or leave it empty';
    end if;
    p_value := to_jsonb(btrim(p_value #>> '{}'));
  elsif p_key = 'app_instapay_link' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) > 200
       or (btrim(p_value #>> '{}') <> '' and btrim(p_value #>> '{}') !~ '^https://ipn\.eg/[A-Za-z0-9._/-]+$') then
      raise exception 'paste the InstaPay payment link (it starts with https://ipn.eg/), or leave it empty';
    end if;
    p_value := to_jsonb(btrim(p_value #>> '{}'));
  else
    raise exception 'unknown control';
  end if;
  select value into v_old from public.app_controls where key = p_key;
  update public.app_controls set value = p_value, updated_by = auth.uid(), updated_at = now() where key = p_key;
  -- The two menu keys stay in step: "menu_enabled" is true only for mode "on".
  if p_key = 'menu_mode' then
    update public.app_controls set value = to_jsonb((p_value #>> '{}') = 'on'), updated_by = auth.uid(), updated_at = now() where key = 'menu_enabled';
  elsif p_key = 'menu_enabled' then
    update public.app_controls set value = case when p_value = 'true'::jsonb then '"on"'::jsonb else '"off"'::jsonb end, updated_by = auth.uid(), updated_at = now() where key = 'menu_mode';
  end if;
  -- Switching the menu off (or to competition) also ends today's dishes that are still open (orders already placed are not touched).
  if (p_key = 'menu_enabled' and p_value = 'false'::jsonb) or (p_key = 'menu_mode' and (p_value #>> '{}') <> 'on') then
    update public.posts set expires_at = now() where kind = 'cooking_today' and expires_at > now();
    get diagnostics v_ended = row_count;
  end if;
  perform public.log_admin_action('control_changed', 'control', p_key, null, jsonb_build_object('from', v_old, 'to', p_value, 'dishes_ended', v_ended));
end;
$$;

-- 2) Competitions.
create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 60),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_communities boolean not null default false,
  -- 'total' = all counted likes of the community; 'best_post' = the likes of its single most-liked counted post.
  score_mode text not null default 'total' check (score_mode in ('total', 'best_post')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  check (ends_at > starts_at)
);
create table public.competition_communities (
  competition_id uuid not null references public.competitions (id) on delete cascade,
  community_id uuid not null references public.communities (id),
  primary key (competition_id, community_id)
);
alter table public.competitions enable row level security;
alter table public.competition_communities enable row level security;
revoke all on public.competitions, public.competition_communities from anon, authenticated;

-- Staff: create or change a competition. A competition that has started can only be changed with a written reason (it is logged).
create or replace function public.admin_save_competition(
  p_id uuid, p_name text, p_starts timestamptz, p_ends timestamptz, p_all boolean, p_community_ids uuid[], p_score_mode text, p_reason text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_old public.competitions;
  v_n int;
begin
  perform public.require_staff(array['owner']);
  if char_length(btrim(coalesce(p_name, ''))) not between 3 and 60 then raise exception 'name the competition (3 to 60 letters)'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'the end must be after the start'; end if;
  if p_score_mode not in ('total', 'best_post') then raise exception 'choose total or best post'; end if;
  if not coalesce(p_all, false) then
    select count(*) into v_n from public.communities where id = any (coalesce(p_community_ids, '{}')) and status = 'approved' and hidden_at is null;
    if v_n = 0 or v_n <> cardinality(coalesce(p_community_ids, '{}')) then raise exception 'choose at least one real community, or all communities'; end if;
  end if;
  -- One competition at a time: windows never overlap, so a post never counts twice.
  if exists (select 1 from public.competitions c where c.cancelled_at is null and (v_id is null or c.id <> v_id) and c.starts_at < p_ends and c.ends_at > p_starts) then
    raise exception 'another competition already covers part of these dates';
  end if;
  if v_id is null then
    insert into public.competitions (name, starts_at, ends_at, all_communities, score_mode, created_by)
      values (btrim(p_name), p_starts, p_ends, coalesce(p_all, false), p_score_mode, auth.uid()) returning id into v_id;
    perform public.log_admin_action('competition_created', 'competition', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'starts_at', p_starts, 'ends_at', p_ends, 'all_communities', coalesce(p_all, false), 'communities', coalesce(p_community_ids, '{}'), 'score_mode', p_score_mode));
  else
    select * into v_old from public.competitions where id = v_id and cancelled_at is null;
    if v_old.id is null then raise exception 'competition not found'; end if;
    if v_old.starts_at <= now() and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'this competition has started: write why you are changing it'; end if;
    if v_old.ends_at <= now() then raise exception 'this competition has ended and can no longer be changed'; end if;
    update public.competitions set name = btrim(p_name), starts_at = p_starts, ends_at = p_ends, all_communities = coalesce(p_all, false),
           score_mode = p_score_mode, updated_at = now() where id = v_id;
    perform public.log_admin_action('competition_changed', 'competition', v_id::text, nullif(btrim(coalesce(p_reason, '')), ''),
      jsonb_build_object('from', to_jsonb(v_old), 'to', jsonb_build_object('name', btrim(p_name), 'starts_at', p_starts, 'ends_at', p_ends, 'all_communities', coalesce(p_all, false), 'communities', coalesce(p_community_ids, '{}'), 'score_mode', p_score_mode)));
  end if;
  delete from public.competition_communities where competition_id = v_id;
  if not coalesce(p_all, false) then
    insert into public.competition_communities (competition_id, community_id) select v_id, unnest(p_community_ids) on conflict do nothing;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_cancel_competition(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'write why the competition is cancelled'; end if;
  update public.competitions set cancelled_at = now(), updated_at = now() where id = p_id and cancelled_at is null;
  if not found then raise exception 'competition not found'; end if;
  perform public.log_admin_action('competition_cancelled', 'competition', p_id::text, btrim(p_reason), '{}'::jsonb);
end;
$$;

-- Staff: the list (newest first) with its state.
create or replace function public.admin_competitions()
returns table (id uuid, name text, starts_at timestamptz, ends_at timestamptz, all_communities boolean, score_mode text, community_ids uuid[], state text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select c.id, c.name, c.starts_at, c.ends_at, c.all_communities, c.score_mode,
           coalesce((select array_agg(cc.community_id) from public.competition_communities cc where cc.competition_id = c.id), '{}'),
           case when c.cancelled_at is not null then 'cancelled' when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end
      from public.competitions c order by c.starts_at desc;
end;
$$;

-- 3) What members read.
-- The standings: one row per community that has a counted like, best first. Same rank for equal scores.
create or replace function public.competition_standings(p_id uuid)
returns table (community_id uuid, community_name text, rank int, score int, likes int, posts int)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  eligible as (
    select po.id as post_id, po.community_id
      from public.posts po, c
     where po.kind = 'signature' and po.removed_at is null and po.community_id is not null
       and po.created_at >= c.starts_at and po.created_at < c.ends_at
       and (c.all_communities or po.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
  ),
  per_post as (
    select e.community_id, e.post_id, count(*)::int as n
      from eligible e
      join public.likes l on l.post_id = e.post_id
      join public.posts po on po.id = e.post_id
      cross join c
     where l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> po.author_id
     group by e.community_id, e.post_id
  ),
  per_community as (
    select pp.community_id, sum(pp.n)::int as likes, max(pp.n)::int as best, count(*)::int as posts
      from per_post pp group by pp.community_id
  )
  select x.community_id, cm.name, (rank() over (order by x.score desc))::int, x.score, x.likes, x.posts
    from (select pc.community_id, pc.likes, pc.posts, case when (select score_mode from c) = 'best_post' then pc.best else pc.likes end as score from per_community pc) x
    join public.communities cm on cm.id = x.community_id and cm.status = 'approved' and cm.hidden_at is null
   order by x.score desc, cm.name
   limit 200;
$$;

-- The competition to show: the running one, else the next to start, else the last one that ended (for 14 days).
create or replace function public.current_competition()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with pick as (
    select c.*, case when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end as state
      from public.competitions c
     where c.cancelled_at is null and c.ends_at > now() - interval '14 days'
     order by case when now() >= c.starts_at and now() < c.ends_at then 0 when now() < c.starts_at then 1 else 2 end,
              case when now() < c.starts_at then c.starts_at end asc, c.ends_at desc
     limit 1
  )
  select jsonb_build_object('id', p.id, 'name', p.name, 'starts_at', p.starts_at, 'ends_at', p.ends_at, 'state', p.state,
                            'score_mode', p.score_mode, 'all_communities', p.all_communities, 'now', now(),
                            'likes', coalesce((select sum(s.likes) from public.competition_standings(p.id) s), 0),
                            'communities_scoring', coalesce((select count(*) from public.competition_standings(p.id) s), 0))
    from pick p;
$$;

revoke all on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text),
  public.admin_cancel_competition(uuid, text), public.admin_competitions(), public.current_competition(), public.competition_standings(uuid) from public, anon;
grant execute on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text),
  public.admin_cancel_competition(uuid, text), public.admin_competitions(), public.current_competition(), public.competition_standings(uuid) to authenticated;
