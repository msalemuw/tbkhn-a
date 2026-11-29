-- Competition banners (founder, 2026-11-29): a competition can carry several banners, each an announcement or a sponsor, with
-- its own picture, one line and link, shown as a swipeable strip on the Competition screen. Replaces the single banner of 0080
-- (the one sponsor already entered is moved across). Pictures live in the public "media" bucket, in the uploading staff member's own
-- folder (the existing rule); only the path is kept here, and it must look like <uploader id>/<file name>, so a banner can never
-- point at an outside picture. Removing a banner is a soft delete with a reason (nothing is truly deleted); every change is logged.

create table public.competition_banners (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions (id) on delete cascade,
  kind text not null check (kind in ('sponsor', 'announcement')),
  title text not null check (char_length(btrim(title)) between 2 and 40),
  body text not null check (char_length(btrim(body)) between 3 and 120),
  link_url text check (link_url ~ '^https://[^ ]{4,250}$'),
  image_path text check (image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  position int not null default 0 check (position between 0 and 99),
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);
create index competition_banners_live on public.competition_banners (competition_id) where removed_at is null;
alter table public.competition_banners enable row level security;
revoke all on public.competition_banners from anon, authenticated;

-- Move the single banner of 0080 across, then retire its columns.
insert into public.competition_banners (competition_id, kind, title, body, link_url)
  select id, 'sponsor', btrim(banner_sponsor), btrim(banner_text), banner_url from public.competitions where banner_sponsor is not null;
alter table public.competitions drop constraint competitions_banner_pair;
alter table public.competitions drop column banner_sponsor, drop column banner_text, drop column banner_url;

-- How many people saw each banner (one event per banner per visit; the click is the existing 'tap' event with the banner's id).
insert into public.app_event_types (name, description) values ('banner_view', 'A competition banner was shown (id = the banner)') on conflict do nothing;

-- admin_save_competition and admin_competitions go back to their plain shape (banners are managed on their own).
drop function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text, text, text, text);
create function public.admin_save_competition(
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

drop function public.admin_competitions();
create function public.admin_competitions()
returns table (id uuid, name text, starts_at timestamptz, ends_at timestamptz, all_communities boolean, score_mode text, community_ids uuid[], state text, banner_count int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select c.id, c.name, c.starts_at, c.ends_at, c.all_communities, c.score_mode,
           coalesce((select array_agg(cc.community_id) from public.competition_communities cc where cc.competition_id = c.id), '{}'),
           case when c.cancelled_at is not null then 'cancelled' when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end,
           (select count(*)::int from public.competition_banners b where b.competition_id = c.id and b.removed_at is null)
      from public.competitions c order by c.starts_at desc;
end;
$$;

-- Staff: the banners of a competition (not the removed ones), in the order they are shown.
create function public.admin_banners(p_competition uuid)
returns table (id uuid, kind text, title text, body text, link_url text, image_path text, "position" int, active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select b.id, b.kind, b.title, b.body, b.link_url, b.image_path, b."position", b.active
      from public.competition_banners b where b.competition_id = p_competition and b.removed_at is null order by b."position", b.created_at;
end;
$$;

-- Staff (owner): add or change a banner. At most 10 per competition.
create function public.admin_save_banner(
  p_id uuid, p_competition uuid, p_kind text, p_title text, p_body text, p_url text, p_image text, p_position int, p_active boolean)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_old public.competition_banners;
  v_t text := btrim(coalesce(p_title, ''));
  v_b text := btrim(coalesce(p_body, ''));
  v_u text := nullif(btrim(coalesce(p_url, '')), '');
  v_i text := nullif(btrim(coalesce(p_image, '')), '');
begin
  perform public.require_staff(array['owner']);
  if not exists (select 1 from public.competitions where id = p_competition and cancelled_at is null and ends_at > now()) then raise exception 'competition not found, or it has ended'; end if;
  if p_kind not in ('sponsor', 'announcement') then raise exception 'choose sponsor or announcement'; end if;
  if char_length(v_t) not between 2 and 40 then raise exception 'the title needs 2 to 40 letters'; end if;
  if char_length(v_b) not between 3 and 120 then raise exception 'the line needs 3 to 120 letters'; end if;
  if v_u is not null and v_u !~ '^https://[^ ]{4,250}$' then raise exception 'the link must start with https://'; end if;
  if v_i is not null and v_i !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$' then raise exception 'the picture must be an uploaded file'; end if;
  if p_position is null or p_position not between 0 and 99 then raise exception 'the order number is 0 to 99'; end if;
  if v_id is null then
    if (select count(*) from public.competition_banners where competition_id = p_competition and removed_at is null) >= 10 then raise exception 'a competition can have at most 10 banners'; end if;
    insert into public.competition_banners (competition_id, kind, title, body, link_url, image_path, position, active, created_by)
      values (p_competition, p_kind, v_t, v_b, v_u, v_i, p_position, coalesce(p_active, true), auth.uid()) returning id into v_id;
    perform public.log_admin_action('competition_banner_added', 'competition_banner', v_id::text, null,
      jsonb_build_object('competition', p_competition, 'kind', p_kind, 'title', v_t, 'body', v_b, 'link_url', v_u, 'image_path', v_i, 'position', p_position, 'active', coalesce(p_active, true)));
  else
    select * into v_old from public.competition_banners where id = v_id and competition_id = p_competition and removed_at is null;
    if v_old.id is null then raise exception 'banner not found'; end if;
    update public.competition_banners set kind = p_kind, title = v_t, body = v_b, link_url = v_u, image_path = v_i, position = p_position, active = coalesce(p_active, true), updated_at = now() where id = v_id;
    perform public.log_admin_action('competition_banner_changed', 'competition_banner', v_id::text, null,
      jsonb_build_object('from', to_jsonb(v_old), 'to', jsonb_build_object('kind', p_kind, 'title', v_t, 'body', v_b, 'link_url', v_u, 'image_path', v_i, 'position', p_position, 'active', coalesce(p_active, true))));
  end if;
  return v_id;
end;
$$;

-- Staff (owner): take a banner down (kept, with the reason, never truly deleted).
create function public.admin_remove_banner(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'write why the banner is removed'; end if;
  update public.competition_banners set removed_at = now(), updated_at = now() where id = p_id and removed_at is null;
  if not found then raise exception 'banner not found'; end if;
  perform public.log_admin_action('competition_banner_removed', 'competition_banner', p_id::text, btrim(p_reason), '{}'::jsonb);
end;
$$;

-- The competition to show, with its live banners (active and not removed) in order.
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
                            'communities_scoring', coalesce((select count(*) from public.competition_standings(p.id) s), 0),
                            'banners', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'title', b.title, 'body', b.body,
                                                                                     'link_url', b.link_url, 'image_path', b.image_path) order by b.position, b.created_at)
                                                   from public.competition_banners b where b.competition_id = p.id and b.removed_at is null and b.active), '[]'::jsonb))
    from pick p;
$$;

revoke all on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text), public.admin_competitions(),
  public.admin_banners(uuid), public.admin_save_banner(uuid, uuid, text, text, text, text, text, int, boolean), public.admin_remove_banner(uuid, text),
  public.current_competition() from public, anon;
grant execute on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text), public.admin_competitions(),
  public.admin_banners(uuid), public.admin_save_banner(uuid, uuid, text, text, text, text, text, int, boolean), public.admin_remove_banner(uuid, text),
  public.current_competition() to authenticated;
