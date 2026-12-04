-- One area ID per place. A member's area is now an ID that points at an approved area community, so "Manial", "Manial (المنيل)"
-- and "المنيل" can never be three different places in the data. The text columns stay (the app and reports still read them) but
-- they are now filled from the area, not typed. How each match was made is kept: area_match says "picked" (the member chose
-- it), "name" (the text matched an approved area exactly), "membership" (they already belong to that one area community) or
-- "admin" (an owner or moderator set it from the Area review list). Nothing is deleted: the first text is kept in area_raw and
-- every change is in the audit log.
alter table public.profiles
  add column if not exists area_id uuid references public.communities (id),
  add column if not exists area_match text check (area_match in ('picked', 'name', 'membership', 'admin')),
  add column if not exists area_matched_at timestamptz,
  add column if not exists area_raw text;
create index if not exists profiles_area_id on public.profiles (area_id) where area_id is not null;
-- Members may only choose their own area (the trigger below checks it is a real approved area). The other new columns are
-- written by the server alone.
grant update (area_id) on public.profiles to authenticated;

alter table public.app_events add column if not exists area_id uuid;
create index if not exists app_events_area_id on public.app_events (area_id, created_at desc) where area_id is not null;

-- Keeps area, governorate and area_id in step on every save. Setting area_id fills the text from the community; changing only
-- the text looks for an exact approved area with that name and governorate.
create or replace function public.profiles_resolve_area() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c public.communities;
begin
  if new.area_id is not null and (tg_op = 'INSERT' or new.area_id is distinct from old.area_id) then
    select * into c from public.communities where id = new.area_id and kind = 'area' and status = 'approved';
    if c.id is null then raise exception 'choose a real area'; end if;
    new.area := c.name;
    new.governorate := c.governorate;
    if tg_op = 'INSERT' or new.area_match is not distinct from old.area_match then new.area_match := 'picked'; end if;
    new.area_matched_at := now();
  elsif tg_op = 'INSERT' or new.area is distinct from old.area or new.governorate is distinct from old.governorate then
    new.area_id := null;
    new.area_match := null;
    new.area_matched_at := null;
    select * into c from public.communities
      where kind = 'area' and status = 'approved' and name = new.area and governorate is not distinct from new.governorate limit 1;
    if c.id is not null then
      new.area_id := c.id;
      new.area_match := 'name';
      new.area_matched_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_resolve_area on public.profiles;
create trigger profiles_resolve_area before insert or update of area, governorate, area_id on public.profiles
  for each row execute function public.profiles_resolve_area();

-- When an admin approves a requested area, the members who asked for it get its ID.
create or replace function public.communities_link_area() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'area' and new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    update public.profiles set area_id = new.id, area_match = 'name'
      where area_id is null and area = new.name and governorate is not distinct from new.governorate;
  end if;
  return null;
end;
$$;
drop trigger if exists communities_link_area on public.communities;
create trigger communities_link_area after insert or update of status on public.communities
  for each row execute function public.communities_link_area();

-- Backfill 1: keep what was written, then match the text exactly.
update public.profiles set area_raw = area where area_raw is null and coalesce(area, '') <> '';
update public.profiles p set area_id = c.id, area_match = 'name'
  from public.communities c
  where p.area_id is null and c.kind = 'area' and c.status = 'approved' and c.name = p.area and c.governorate is not distinct from p.governorate;
-- Backfill 2: members whose text does not match but who belong to exactly one approved area community.
update public.profiles p set area_id = m.community_id, area_match = 'membership'
  from (
    select cm.user_id, (array_agg(cm.community_id))[1] as community_id
    from public.community_members cm
    join public.communities c on c.id = cm.community_id and c.kind = 'area' and c.status = 'approved'
    group by cm.user_id having count(*) = 1
  ) m
  where p.id = m.user_id and p.area_id is null and coalesce(p.area, '') <> '';
-- Backfill 3: events get the area of their member (the home area today; new events carry the area at the time).
update public.app_events e set area_id = p.area_id from public.profiles p where p.id = e.user_id and p.area_id is not null and e.area_id is null;

-- New events carry the area ID. (Same function as before, plus area_id.)
create or replace function public.log_events(p_events jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  a text;
  g text;
  aid uuid;
begin
  if me is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 50 then return; end if;
  select area, governorate, area_id into a, g, aid from public.profiles where id = me;
  insert into public.app_events (user_id, session_id, event, screen, target_type, target_id, value, duration_ms, area, governorate, platform, app_version, props, created_at,
                                 surface, position, slide, view_count, campaign_id, event_uid, area_id)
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
         left(e->>'eid', 80),
         aid
  from jsonb_array_elements(p_events) e
  where e->>'event' in (select name from public.app_event_types)
  on conflict do nothing;
exception when others then
  -- Tracking must never break the app.
  return;
end;
$$;

-- Staff: members whose area could not be matched on its own (the Area review list), with the area communities they already belong to.
create or replace function public.admin_area_review()
returns table (user_id uuid, username text, area_text text, governorate text, member_of jsonb, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select p.id, p.username, p.area, p.governorate,
           coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)) from public.community_members m
                     join public.communities c on c.id = m.community_id and c.kind = 'area' where m.user_id = p.id), '[]'::jsonb),
           p.created_at
    from public.profiles p
    where p.area_id is null and coalesce(p.area, '') <> ''
    order by p.created_at desc;
end;
$$;

-- Staff: set a member's area from the review list. Logged with before and after.
create or replace function public.admin_set_member_area(p_user uuid, p_area uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.profiles;
begin
  perform public.require_staff(array['owner', 'moderator']);
  select * into v_old from public.profiles where id = p_user;
  if v_old.id is null then raise exception 'member not found'; end if;
  if not exists (select 1 from public.communities where id = p_area and kind = 'area' and status = 'approved') then raise exception 'choose an approved area'; end if;
  update public.profiles set area_id = p_area, area_match = 'admin' where id = p_user;
  insert into public.community_members (community_id, user_id) values (p_area, p_user) on conflict do nothing;
  perform public.log_admin_action('member_area_set', 'profile', p_user::text, nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('from', jsonb_build_object('area', v_old.area, 'governorate', v_old.governorate, 'area_id', v_old.area_id), 'to', jsonb_build_object('area_id', p_area)));
end;
$$;

revoke all on function public.admin_area_review(), public.admin_set_member_area(uuid, uuid, text) from public, anon;
grant execute on function public.admin_area_review(), public.admin_set_member_area(uuid, uuid, text) to authenticated;
