-- Add a creator from the member list: search all members, then one click puts a member in the Creators list.
-- Staff only (owner and moderators). Nothing is deleted; a member already in the list is restored if archived.

-- Members to pick from. An empty search shows members who gave a social link or said "creator" first, then the newest.
create function public.admin_creator_candidates(p_query text default null)
returns table (id uuid, username text, display_name text, area text, is_creator boolean, instagram_url text, tiktok_url text,
               facebook_url text, posts int, joined_at timestamptz, in_list boolean, creator_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select p.id, p.username, p.display_name, p.area, coalesce(p.is_creator, false), p.instagram_url, p.tiktok_url, p.facebook_url,
           (select count(*)::int from public.posts x where x.author_id = p.id),
           p.created_at, c.id is not null, c.id
      from public.profiles p
      left join public.creator_pipeline c on c.member_id = p.id
     where p.username is not null
       and (v_q = ''
            or lower(p.username) like '%' || replace(v_q, '@', '') || '%'
            or lower(coalesce(p.display_name, '')) like '%' || v_q || '%'
            or lower(coalesce(p.instagram_url, '')) like '%' || replace(v_q, '@', '') || '%'
            or lower(coalesce(p.tiktok_url, '')) like '%' || replace(v_q, '@', '') || '%')
     order by (c.id is not null), coalesce(p.is_creator, false) desc,
              (p.instagram_url is not null or p.tiktok_url is not null or p.facebook_url is not null) desc, p.created_at desc
     limit 40;
end;
$$;

-- Puts one member in the Creators list (or finds their row) and returns its id.
create function public.admin_add_member_as_creator(p_member uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.require_staff(array['owner', 'moderator']);
  r public.creator_pipeline;
begin
  if not exists (select 1 from public.profiles where id = p_member) then raise exception 'Member not found'; end if;
  -- Joins a reached-out row with the same handle if there is one, and fills empty handles from the member's links.
  perform public.creator_pipeline_link(p_member);
  select * into r from public.creator_pipeline where member_id = p_member;
  if not found then
    insert into public.creator_pipeline (member_id, status, found_via, created_by)
    values (p_member, 'signed_up', 'signed_up_in_app', me)
    returning * into r;
    perform public.creator_pipeline_link(p_member);
  elsif r.archived_at is not null then
    update public.creator_pipeline set archived_at = null where id = r.id;
  end if;
  perform public.log_admin_action('creator_added', 'creator', r.id::text, null, jsonb_build_object('member', p_member));
  return r.id;
end;
$$;

revoke execute on function public.admin_creator_candidates(text), public.admin_add_member_as_creator(uuid) from public, anon;
grant execute on function public.admin_creator_candidates(text), public.admin_add_member_as_creator(uuid) to authenticated;
