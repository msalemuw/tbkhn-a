-- Competition screen, round 2 (founder, 2026-11-29): the top 3 MEMBERS overall (with their community), a searchable
-- "Rankings per community" list (each community with its top 3 members), and an optional sponsor banner per competition.
-- Same counting rules as 0079: signature posts made inside the window, likes given inside the window, no self-likes,
-- no removed posts, no excluded members. Reads go through functions only; nothing here exposes anything beyond a member's
-- public name, handle and photo (the same fields every post already shows).

-- 1) Sponsor banner on a competition: a sponsor name, one line, and an optional https link. All three can be empty (no banner).
alter table public.competitions
  add column banner_sponsor text check (char_length(btrim(banner_sponsor)) between 2 and 40),
  add column banner_text text check (char_length(btrim(banner_text)) between 3 and 120),
  add column banner_url text check (banner_url ~ '^https://[^ ]{4,250}$'),
  add constraint competitions_banner_pair check ((banner_sponsor is null) = (banner_text is null) and (banner_url is null or banner_sponsor is not null));

drop function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text);
create function public.admin_save_competition(
  p_id uuid, p_name text, p_starts timestamptz, p_ends timestamptz, p_all boolean, p_community_ids uuid[], p_score_mode text, p_reason text,
  p_banner_sponsor text default null, p_banner_text text default null, p_banner_url text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_old public.competitions;
  v_n int;
  v_sp text := nullif(btrim(coalesce(p_banner_sponsor, '')), '');
  v_tx text := nullif(btrim(coalesce(p_banner_text, '')), '');
  v_url text := nullif(btrim(coalesce(p_banner_url, '')), '');
begin
  perform public.require_staff(array['owner']);
  if char_length(btrim(coalesce(p_name, ''))) not between 3 and 60 then raise exception 'name the competition (3 to 60 letters)'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'the end must be after the start'; end if;
  if p_score_mode not in ('total', 'best_post') then raise exception 'choose total or best post'; end if;
  if (v_sp is null) <> (v_tx is null) then raise exception 'a banner needs both the sponsor name and its line (or leave both empty)'; end if;
  if v_sp is not null and char_length(v_sp) not between 2 and 40 then raise exception 'sponsor name: 2 to 40 letters'; end if;
  if v_tx is not null and char_length(v_tx) not between 3 and 120 then raise exception 'banner line: 3 to 120 letters'; end if;
  if v_url is not null and (v_sp is null or v_url !~ '^https://[^ ]{4,250}$') then raise exception 'the banner link must start with https://'; end if;
  if not coalesce(p_all, false) then
    select count(*) into v_n from public.communities where id = any (coalesce(p_community_ids, '{}')) and status = 'approved' and hidden_at is null;
    if v_n = 0 or v_n <> cardinality(coalesce(p_community_ids, '{}')) then raise exception 'choose at least one real community, or all communities'; end if;
  end if;
  if exists (select 1 from public.competitions c where c.cancelled_at is null and (v_id is null or c.id <> v_id) and c.starts_at < p_ends and c.ends_at > p_starts) then
    raise exception 'another competition already covers part of these dates';
  end if;
  if v_id is null then
    insert into public.competitions (name, starts_at, ends_at, all_communities, score_mode, created_by, banner_sponsor, banner_text, banner_url)
      values (btrim(p_name), p_starts, p_ends, coalesce(p_all, false), p_score_mode, auth.uid(), v_sp, v_tx, v_url) returning id into v_id;
    perform public.log_admin_action('competition_created', 'competition', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'starts_at', p_starts, 'ends_at', p_ends, 'all_communities', coalesce(p_all, false), 'communities', coalesce(p_community_ids, '{}'), 'score_mode', p_score_mode,
                         'banner_sponsor', v_sp, 'banner_text', v_tx, 'banner_url', v_url));
  else
    select * into v_old from public.competitions where id = v_id and cancelled_at is null;
    if v_old.id is null then raise exception 'competition not found'; end if;
    if v_old.starts_at <= now() and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'this competition has started: write why you are changing it'; end if;
    if v_old.ends_at <= now() then raise exception 'this competition has ended and can no longer be changed'; end if;
    update public.competitions set name = btrim(p_name), starts_at = p_starts, ends_at = p_ends, all_communities = coalesce(p_all, false),
           score_mode = p_score_mode, banner_sponsor = v_sp, banner_text = v_tx, banner_url = v_url, updated_at = now() where id = v_id;
    perform public.log_admin_action('competition_changed', 'competition', v_id::text, nullif(btrim(coalesce(p_reason, '')), ''),
      jsonb_build_object('from', to_jsonb(v_old), 'to', jsonb_build_object('name', btrim(p_name), 'starts_at', p_starts, 'ends_at', p_ends, 'all_communities', coalesce(p_all, false), 'communities', coalesce(p_community_ids, '{}'), 'score_mode', p_score_mode,
                         'banner_sponsor', v_sp, 'banner_text', v_tx, 'banner_url', v_url)));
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
returns table (id uuid, name text, starts_at timestamptz, ends_at timestamptz, all_communities boolean, score_mode text, community_ids uuid[], state text,
               banner_sponsor text, banner_text text, banner_url text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select c.id, c.name, c.starts_at, c.ends_at, c.all_communities, c.score_mode,
           coalesce((select array_agg(cc.community_id) from public.competition_communities cc where cc.competition_id = c.id), '{}'),
           case when c.cancelled_at is not null then 'cancelled' when now() < c.starts_at then 'upcoming' when now() < c.ends_at then 'running' else 'ended' end,
           c.banner_sponsor, c.banner_text, c.banner_url
      from public.competitions c order by c.starts_at desc;
end;
$$;

-- The competition to show, now with its banner.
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
                            'banner_sponsor', p.banner_sponsor, 'banner_text', p.banner_text, 'banner_url', p.banner_url)
    from pick p;
$$;

-- 2) Members' scores: per member and community, the likes on their counted posts there (total, or their best post in best_post mode).
create function public.competition_member_scores(p_id uuid)
returns table (user_id uuid, community_id uuid, community_name text, score int, likes int)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  per_post as (
    select po.author_id, po.community_id, po.id as post_id, count(*)::int as n
      from public.posts po
      cross join c
      join public.likes l on l.post_id = po.id
     where po.kind = 'signature' and po.removed_at is null and po.community_id is not null
       and po.created_at >= c.starts_at and po.created_at < c.ends_at
       and l.created_at >= c.starts_at and l.created_at < c.ends_at and l.user_id <> po.author_id
       and (c.all_communities or po.community_id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and not exists (select 1 from public.ranking_exclusions x where x.user_id = po.author_id)
     group by po.author_id, po.community_id, po.id
  )
  select pp.author_id, pp.community_id, cm.name,
         (case when (select score_mode from c) = 'best_post' then max(pp.n) else sum(pp.n) end)::int,
         sum(pp.n)::int
    from per_post pp
    join public.communities cm on cm.id = pp.community_id and cm.status = 'approved' and cm.hidden_at is null
   group by pp.author_id, pp.community_id, cm.name;
$$;

-- The top members overall (default 3). A member is shown once, with the community where they scored most.
create function public.competition_top_members(p_id uuid, p_limit int default 3)
returns table (user_id uuid, username text, display_name text, avatar_path text, community_id uuid, community_name text, rank int, score int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.competition_member_scores(p_id)),
  best as (
    select distinct on (s.user_id) s.user_id, s.community_id, s.community_name from s order by s.user_id, s.score desc, s.community_name
  ),
  tot as (
    select s.user_id, (case when (select score_mode from public.competitions where id = p_id) = 'best_post' then max(s.score) else sum(s.score) end)::int as score
      from s group by s.user_id
  ),
  ranked as (
    select t.user_id, t.score, (rank() over (order by t.score desc))::int as rank from tot t
  )
  select r.user_id, p.username, p.display_name, p.avatar_path, b.community_id, b.community_name, r.rank, r.score
    from ranked r
    join best b on b.user_id = r.user_id
    join public.profiles p on p.id = r.user_id
   where r.rank <= greatest(1, least(coalesce(p_limit, 3), 10))
   order by r.rank, p.username
   limit 10;
$$;

-- Rankings per community: every taking-part community (best first, then A to Z) with its top 3 members. Searchable by name, paged.
create function public.competition_community_tops(p_id uuid, p_query text default null, p_limit int default 20, p_offset int default 0)
returns table (community_id uuid, community_name text, rank int, score int, top jsonb)
language sql stable security definer set search_path = '' as $$
  with c as (select * from public.competitions where id = p_id and cancelled_at is null),
  comms as (
    select cm.id, cm.name
      from public.communities cm, c
     where cm.status = 'approved' and cm.hidden_at is null
       and (c.all_communities or cm.id in (select cc.community_id from public.competition_communities cc where cc.competition_id = c.id))
       and (nullif(btrim(coalesce(p_query, '')), '') is null
            or cm.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ),
  st as (select * from public.competition_standings(p_id)),
  ms as (
    select m.*, (row_number() over (partition by m.community_id order by m.score desc, m.user_id))::int as rn
      from public.competition_member_scores(p_id) m
  )
  select cm.id, cm.name, st.rank, coalesce(st.score, 0),
         coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'username', p.username, 'display_name', p.display_name,
                                                      'avatar_path', p.avatar_path, 'rank', m.rn, 'score', m.score) order by m.rn)
                     from ms m join public.profiles p on p.id = m.user_id
                    where m.community_id = cm.id and m.rn <= 3), '[]'::jsonb)
    from comms cm
    left join st on st.community_id = cm.id
   order by st.rank nulls last, cm.name
   limit greatest(1, least(coalesce(p_limit, 20), 50)) offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text, text, text, text),
  public.admin_competitions(), public.current_competition(), public.competition_member_scores(uuid), public.competition_top_members(uuid, int),
  public.competition_community_tops(uuid, text, int, int) from public, anon;
grant execute on function public.admin_save_competition(uuid, text, timestamptz, timestamptz, boolean, uuid[], text, text, text, text, text),
  public.admin_competitions(), public.current_competition(), public.competition_top_members(uuid, int), public.competition_community_tops(uuid, text, int, int) to authenticated;
-- The raw per-member scores stay server-side (used by the two functions above, which run as their owner).
revoke execute on function public.competition_member_scores(uuid) from authenticated;
