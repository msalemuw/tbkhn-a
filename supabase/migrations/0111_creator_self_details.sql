-- Creators fill in their own details (Edit profile > "Your creator details" in the app).
-- They pick a follower range per platform (we never ask a member to type an exact number; staff can add exact numbers in
-- admin, and an exact number always wins), their niche, past brand work, and whether they are OK being introduced to
-- brands. All fixed lists or the brand list, no free text except a brand that is not in the list yet (kept for review).
-- Every change is in the change history (audit_log) with the member as the actor.

alter table public.creator_pipeline
  add column instagram_range text check (instagram_range in ('under_10k', '10k_50k', '50k_100k', '100k_500k', '500k_1m', '1m_plus')),
  add column tiktok_range text check (tiktok_range in ('under_10k', '10k_50k', '50k_100k', '100k_500k', '500k_1m', '1m_plus')),
  add column facebook_range text check (facebook_range in ('under_10k', '10k_50k', '50k_100k', '100k_500k', '500k_1m', '1m_plus')),
  add column youtube_range text check (youtube_range in ('under_10k', '10k_50k', '50k_100k', '100k_500k', '500k_1m', '1m_plus'));

-- The biggest of the ranges a creator picked, as the same label staff see for exact numbers.
create function public.creator_declared_best(a text, b text, c text, d text) returns text
language sql immutable set search_path = '' as $$
  select (array['Under 10K', '10K-50K', '50K-100K', '100K-500K', '500K-1M', '1M+'])[max(i)]
    from unnest(array[a, b, c, d]) x
    cross join lateral (select array_position(array['under_10k', '10k_50k', '50k_100k', '100k_500k', '500k_1m', '1m_plus'], x) as i) p
   where i is not null;
$$;
revoke execute on function public.creator_declared_best(text, text, text, text) from public, anon;
grant execute on function public.creator_declared_best(text, text, text, text) to authenticated;

-- Staff list: same as before, but the range falls back to what the creator picked when there is no exact number.
create or replace function public.admin_creator_pipeline(p_archived boolean default false)
returns table (
  id uuid, member_id uuid, username text, name text, email text, status text, niches text[],
  instagram_handle text, tiktok_handle text, facebook_handle text, youtube_handle text,
  instagram_followers int, tiktok_followers int, facebook_followers int, youtube_followers int,
  biggest_range text, followers_checked_on date,
  area_id uuid, area text, governorate text,
  best_channel text, contact_phone text, contact_email text, found_via text,
  share_with_brands text, share_answer_on date, next_follow_up_on date, notes text,
  last_contact_on date, contacts int, brand_work text,
  posts int, followers_here int, joined_at timestamptz, archived_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    select c.id, c.member_id, p.username, coalesce(c.display_name, p.display_name), u.email::text, c.status, c.niches,
           c.instagram_handle, c.tiktok_handle, c.facebook_handle, c.youtube_handle,
           c.instagram_followers, c.tiktok_followers, c.facebook_followers, c.youtube_followers,
           coalesce(public.creator_follower_range(greatest(c.instagram_followers, c.tiktok_followers, c.facebook_followers, c.youtube_followers)),
                    public.creator_declared_best(c.instagram_range, c.tiktok_range, c.facebook_range, c.youtube_range)),
           c.followers_checked_on,
           coalesce(c.area_id, p.area_id), coalesce(a.name, p.area), coalesce(a.governorate, p.governorate),
           c.best_channel, c.contact_phone, c.contact_email, c.found_via,
           c.share_with_brands, c.share_answer_on, c.next_follow_up_on, c.notes,
           (select max(k.contacted_on) from public.creator_contacts k where k.creator_id = c.id),
           (select count(*)::int from public.creator_contacts k where k.creator_id = c.id),
           (select string_agg(coalesce(b.name_en, w.brand_text) || ' (' || replace(w.kind, '_', ' ') || coalesce(', ' || w.year, '') || ')', '; ' order by w.year desc nulls last, w.created_at)
              from public.creator_brand_work w left join public.food_brands b on b.brand_id = w.brand_id
             where w.creator_id = c.id and w.archived_at is null),
           case when c.member_id is null then null else (select count(*)::int from public.posts x where x.author_id = c.member_id) end,
           case when c.member_id is null then null else (select count(*)::int from public.follows f where f.followee_id = c.member_id) end,
           p.created_at, c.archived_at, c.created_at
      from public.creator_pipeline c
      left join public.profiles p on p.id = c.member_id
      left join auth.users u on u.id = c.member_id
      left join public.communities a on a.id = c.area_id
     where (c.archived_at is not null) = p_archived
     order by c.updated_at desc, c.id
     limit 5000;
end;
$$;


-- One clear brand-list match for typed text (name, Arabic name or alias), else null.
create function public.creator_match_brand(t text) returns text
language sql stable security definer set search_path = '' as $$
  select case when count(distinct x.brand_id) = 1 then min(x.brand_id) end from (
    select fb.brand_id from public.food_brands fb where fb.status <> 'retired' and (lower(fb.name_en) = lower(trim(t)) or fb.name_ar = trim(t))
    union all
    select a.brand_id from public.food_brand_aliases a join public.food_brands fb on fb.brand_id = a.brand_id
     where fb.status <> 'retired' and (a.normalized_key = lower(trim(t)) or lower(a.display_text) = lower(trim(t)))
  ) x;
$$;
revoke execute on function public.creator_match_brand(text) from public, anon, authenticated;

-- The signed-in creator's own row (made on the spot if they said they are a creator and the sign-up link missed it).
create function public.creator_my_row() returns public.creator_pipeline
language plpgsql security definer set search_path = '' as $$
declare r public.creator_pipeline;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select * into r from public.creator_pipeline where member_id = auth.uid();
  if not found then
    perform public.creator_pipeline_link(auth.uid());
    select * into r from public.creator_pipeline where member_id = auth.uid();
  end if;
  if not found then raise exception 'Say you are a creator in Edit profile first'; end if;
  return r;
end;
$$;
revoke execute on function public.creator_my_row() from public, anon, authenticated;

create function public.my_creator_details() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.creator_pipeline;
begin
  if auth.uid() is null then raise exception 'not allowed'; end if;
  select * into r from public.creator_pipeline where member_id = auth.uid() and archived_at is null;
  if not found then return null; end if;
  return jsonb_build_object(
    'ranges', jsonb_build_object('instagram', r.instagram_range, 'tiktok', r.tiktok_range, 'facebook', r.facebook_range, 'youtube', r.youtube_range),
    'niches', to_jsonb(r.niches),
    'share_with_brands', r.share_with_brands,
    'brands', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'brand', coalesce(b.name_en, w.brand_text), 'kind', w.kind, 'year', w.year)
                 order by w.year desc nulls last, w.created_at), '[]')
                 from public.creator_brand_work w left join public.food_brands b on b.brand_id = w.brand_id
                where w.creator_id = r.id and w.archived_at is null));
end;
$$;

-- p may hold: ranges {instagram|tiktok|facebook|youtube: code or null}, niches [..], share_with_brands yes|no|unknown.
create function public.save_my_creator_details(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.creator_pipeline; n public.creator_pipeline; k text;
begin
  r := public.creator_my_row();
  n := r;
  if p ? 'ranges' then
    foreach k in array array['instagram', 'tiktok', 'facebook', 'youtube'] loop
      if (p -> 'ranges') ? k then
        case k
          when 'instagram' then n.instagram_range := nullif(p -> 'ranges' ->> k, '');
          when 'tiktok' then n.tiktok_range := nullif(p -> 'ranges' ->> k, '');
          when 'facebook' then n.facebook_range := nullif(p -> 'ranges' ->> k, '');
          else n.youtube_range := nullif(p -> 'ranges' ->> k, '');
        end case;
      end if;
    end loop;
  end if;
  if p ? 'niches' then
    n.niches := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(p -> 'niches') x), '{}');
  end if;
  if p ? 'share_with_brands' then
    n.share_with_brands := coalesce(nullif(p ->> 'share_with_brands', ''), 'unknown');
    if n.share_with_brands = 'unknown' then n.share_answer_on := null;
    elsif n.share_with_brands is distinct from r.share_with_brands then n.share_answer_on := current_date; end if;
  end if;
  if n is distinct from r then
    update public.creator_pipeline c set instagram_range = n.instagram_range, tiktok_range = n.tiktok_range,
           facebook_range = n.facebook_range, youtube_range = n.youtube_range, niches = n.niches,
           share_with_brands = n.share_with_brands, share_answer_on = n.share_answer_on
     where c.id = r.id;
  end if;
exception when check_violation then raise exception 'One of the answers is not on the list';
end;
$$;

create function public.add_my_creator_brand(p_brand_text text, p_kind text, p_year int default null, p_brand_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.creator_pipeline;
        t text := trim(coalesce(p_brand_text, ''));
        b text := nullif(p_brand_id, '');
        m text;
        v uuid;
begin
  r := public.creator_my_row();
  if b is not null then
    if not exists (select 1 from public.food_brands where brand_id = b and status <> 'retired') then raise exception 'Brand not found'; end if;
    m := 'picked';
    if t = '' then select name_en into t from public.food_brands where brand_id = b; end if;
  elsif t <> '' then
    b := public.creator_match_brand(t);
    if b is not null then m := 'name'; end if;
  end if;
  if t = '' then raise exception 'Type or pick the brand'; end if;
  if (select count(*) from public.creator_brand_work where creator_id = r.id and archived_at is null) >= 50 then
    raise exception 'That is a lot of brands for now. Remove one first.';
  end if;
  insert into public.creator_brand_work (creator_id, brand_text, brand_id, brand_match, year, kind, created_by)
  values (r.id, t, b, m, p_year, p_kind, auth.uid()) returning id into v;
  return v;
exception when check_violation then raise exception 'Check the year and the kind of work';
end;
$$;

create function public.remove_my_creator_brand(p_work_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.creator_pipeline;
begin
  r := public.creator_my_row();
  update public.creator_brand_work set archived_at = coalesce(archived_at, now()) where id = p_work_id and creator_id = r.id;
  if not found then raise exception 'Not found'; end if;
end;
$$;

revoke execute on function public.my_creator_details(), public.save_my_creator_details(jsonb),
  public.add_my_creator_brand(text, text, int, text), public.remove_my_creator_brand(uuid) from public, anon;
grant execute on function public.my_creator_details(), public.save_my_creator_details(jsonb),
  public.add_my_creator_brand(text, text, int, text), public.remove_my_creator_brand(uuid) to authenticated;

insert into public.app_event_types (name, description) values
  ('creator_details_opened', 'A creator opened "Your creator details" in Edit profile'),
  ('creator_details_saved', 'A creator saved their creator details (value = yes, no or unknown for being introduced to brands)')
on conflict do nothing;
