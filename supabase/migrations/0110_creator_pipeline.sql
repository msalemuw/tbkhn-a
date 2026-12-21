-- Creator pipeline: one admin list of bloggers and creators, both the ones who signed up and the ones we reached out to
-- who have not joined yet. Used for headhunting and for answering brands who ask for creators with their followers
-- and past brand work.
--
-- Clean data: one row per creator, each Instagram/TikTok/Facebook/YouTube handle can exist only once, statuses, niches,
-- channels and kinds of brand work are fixed lists, brands link to the brand list (food_brands) and areas to the
-- area ID. Members who answer "Yes, I'm a creator" appear on their own, and a reached-out row joins its member as soon
-- as someone signs up with the same handle.
-- Security: members cannot read or write these tables; staff use the admin_* functions only. Every change goes into
-- the change history (audit_log). Nothing is deleted: rows and brand entries are archived instead.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- A handle from whatever was typed or saved: a full link, "@name" or "name". Lowercase, without the site or the "@".
-- Returns null when nothing usable is left.
create function public.creator_handle(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare s text := lower(trim(coalesce(p, '')));
        fb text;
begin
  if s = '' then return null; end if;
  -- Facebook profile links without a username: keep the number.
  fb := substring(s from 'profile\.php\?id=([0-9]+)');
  if fb is not null then return fb; end if;
  s := regexp_replace(s, '[?#].*$', '');
  -- Facebook share links (facebook.com/share/...) and other non-profile paths carry no username: not a handle.
  if s ~ '^(https?://)?([a-z]+\.)?(facebook\.com|fb\.com)/(share|sharer|watch|reel|reels|groups|pages|people|p|story\.php|permalink\.php|photo|photos|videos|events|marketplace|login)(/|$)' then return null; end if;
  s := regexp_replace(s, '^(https?://)?([a-z]+\.)?(instagram\.com|tiktok\.com|facebook\.com|fb\.com|youtube\.com|youtu\.be)/', '');
  s := regexp_replace(s, '^(channel|c|user)/', '');
  s := split_part(s, '/', 1);
  s := ltrim(s, '@');
  if s in ('share', 'sharer', 'watch', 'reel', 'reels', 'groups', 'pages', 'people', 'p', 'explore', 'accounts', 'login') then return null; end if;
  if s !~ '^[a-z0-9._-]{1,100}$' then return null; end if;
  return s;
end;
$$;

-- Follower ranges brands ask for, worked out from the number so they never disagree with it.
create function public.creator_follower_range(n int) returns text
language sql immutable set search_path = '' as $$
  select case when n is null then null
              when n < 10000 then 'Under 10K'
              when n < 50000 then '10K-50K'
              when n < 100000 then '50K-100K'
              when n < 500000 then '100K-500K'
              when n < 1000000 then '500K-1M'
              else '1M+' end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.creator_pipeline (
  id uuid primary key default gen_random_uuid(),
  member_id uuid unique references public.profiles (id) on delete set null,
  display_name text check (display_name is null or char_length(display_name) between 1 and 120),
  instagram_handle text unique check (instagram_handle is null or instagram_handle = public.creator_handle(instagram_handle)),
  tiktok_handle text unique check (tiktok_handle is null or tiktok_handle = public.creator_handle(tiktok_handle)),
  facebook_handle text unique check (facebook_handle is null or facebook_handle = public.creator_handle(facebook_handle)),
  youtube_handle text unique check (youtube_handle is null or youtube_handle = public.creator_handle(youtube_handle)),
  instagram_followers int check (instagram_followers between 0 and 1000000000),
  tiktok_followers int check (tiktok_followers between 0 and 1000000000),
  facebook_followers int check (facebook_followers between 0 and 1000000000),
  youtube_followers int check (youtube_followers between 0 and 1000000000),
  followers_checked_on date,
  status text not null default 'spotted'
    check (status in ('spotted', 'contacted', 'replied', 'signed_up', 'posting', 'brand_ready', 'not_now')),
  niches text[] not null default '{}'
    check (niches <@ array['egyptian_home', 'baking_desserts', 'healthy', 'family_budget', 'chef', 'lifestyle', 'other']::text[]),
  area_id uuid references public.communities (id),
  best_channel text check (best_channel in ('instagram_dm', 'tiktok_dm', 'whatsapp', 'phone', 'email', 'agency', 'event')),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9]{8,15}$'),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 200 and contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  found_via text check (found_via in ('instagram', 'tiktok', 'facebook', 'youtube', 'event', 'referral', 'agency', 'signed_up_in_app', 'other')),
  -- What the creator told us about being introduced to brands. Only "yes" rows ever go into a brand-safe export.
  share_with_brands text not null default 'unknown' check (share_with_brands in ('unknown', 'yes', 'no')),
  share_answer_on date,
  next_follow_up_on date,
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index creator_pipeline_status_idx on public.creator_pipeline (status) where archived_at is null;

-- Every time someone on our side reached out (or heard back).
create table public.creator_contacts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creator_pipeline (id),
  contacted_on date not null default current_date,
  channel text not null check (channel in ('instagram_dm', 'tiktok_dm', 'whatsapp', 'phone', 'email', 'agency', 'event')),
  direction text not null default 'we_reached_out' check (direction in ('we_reached_out', 'they_replied')),
  note text check (note is null or char_length(note) <= 500),
  staff_id uuid,
  created_at timestamptz not null default now()
);
create index creator_contacts_creator_idx on public.creator_contacts (creator_id, contacted_on desc);

-- Past brand work (ambassador, paid post, gifted, event). The typed text is kept; brand_id links to the brand list.
create table public.creator_brand_work (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creator_pipeline (id),
  brand_text text not null check (char_length(trim(brand_text)) between 1 and 120),
  brand_id text references public.food_brands (brand_id),
  brand_match text check (brand_match in ('picked', 'name')),
  year int check (year between 2005 and 2100),
  kind text not null check (kind in ('ambassador', 'paid_post', 'gifted', 'event', 'other')),
  archived_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index creator_brand_work_creator_idx on public.creator_brand_work (creator_id);
create index creator_brand_work_brand_idx on public.creator_brand_work (brand_id) where brand_id is not null;

alter table public.creator_pipeline enable row level security;
alter table public.creator_contacts enable row level security;
alter table public.creator_brand_work enable row level security;
revoke all on public.creator_pipeline, public.creator_contacts, public.creator_brand_work from anon, authenticated;

-- Change history, same as member data.
create trigger audit_creator_pipeline after insert or update or delete on public.creator_pipeline for each row execute function public.audit_row();
create trigger audit_creator_contacts after insert or update or delete on public.creator_contacts for each row execute function public.audit_row();
create trigger audit_creator_brand_work after insert or update or delete on public.creator_brand_work for each row execute function public.audit_row();

-- Nothing is ever deleted from these tables, not even by mistake from the dashboard.
create function public.creator_no_delete() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Creator records are archived, never deleted';
end;
$$;
create trigger creator_pipeline_no_delete before delete on public.creator_pipeline for each row execute function public.creator_no_delete();
create trigger creator_contacts_no_delete before delete on public.creator_contacts for each row execute function public.creator_no_delete();
create trigger creator_brand_work_no_delete before delete on public.creator_brand_work for each row execute function public.creator_no_delete();

create function public.creator_pipeline_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger creator_pipeline_touch before update on public.creator_pipeline for each row execute function public.creator_pipeline_touch();

-- ---------------------------------------------------------------------------
-- Members join the list on their own
-- ---------------------------------------------------------------------------
-- Called whenever a member's creator answer or social links change. Links the member to a reached-out row with the same
-- handle (and moves it to "Signed up"), or adds a new row when they said they are a creator. Fills handles that are
-- still empty. Never blocks the member's own save.
create function public.creator_pipeline_link(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  ig text; tt text; fb text;
  r public.creator_pipeline;
begin
  select * into p from public.profiles where id = p_member;
  if not found then return; end if;
  ig := public.creator_handle(p.instagram_url);
  tt := public.creator_handle(p.tiktok_url);
  fb := public.creator_handle(p.facebook_url);

  select * into r from public.creator_pipeline where member_id = p_member;
  if not found then
    select * into r from public.creator_pipeline c
     where c.member_id is null
       and ((ig is not null and c.instagram_handle = ig) or (tt is not null and c.tiktok_handle = tt) or (fb is not null and c.facebook_handle = fb))
     order by c.created_at limit 1;
    if found then
      update public.creator_pipeline set member_id = p_member,
             status = case when status in ('spotted', 'contacted', 'replied', 'not_now') then 'signed_up' else status end,
             archived_at = null
       where id = r.id;
    elsif p.is_creator then
      -- The area stays empty here: the list shows the member's own area, so it never goes stale.
      insert into public.creator_pipeline (member_id, status, found_via)
      values (p_member, 'signed_up', 'signed_up_in_app')
      returning * into r;
    else
      return;
    end if;
  end if;

  -- Fill empty handles from the member's links, unless another row already holds that handle.
  update public.creator_pipeline c set
    instagram_handle = coalesce(c.instagram_handle, case when ig is not null and not exists (select 1 from public.creator_pipeline o where o.instagram_handle = ig) then ig end),
    tiktok_handle = coalesce(c.tiktok_handle, case when tt is not null and not exists (select 1 from public.creator_pipeline o where o.tiktok_handle = tt) then tt end),
    facebook_handle = coalesce(c.facebook_handle, case when fb is not null and not exists (select 1 from public.creator_pipeline o where o.facebook_handle = fb) then fb end)
   where c.member_id = p_member
     and ((c.instagram_handle is null and ig is not null) or (c.tiktok_handle is null and tt is not null) or (c.facebook_handle is null and fb is not null));
end;
$$;
revoke execute on function public.creator_pipeline_link(uuid) from public, anon, authenticated;

create function public.profiles_creator_pipeline() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.is_creator is distinct from old.is_creator or new.instagram_url is distinct from old.instagram_url
     or new.tiktok_url is distinct from old.tiktok_url or new.facebook_url is distinct from old.facebook_url then
    begin
      perform public.creator_pipeline_link(new.id);
    exception when others then
      raise warning 'creator_pipeline_link(%) failed: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;
revoke execute on function public.profiles_creator_pipeline() from public, anon, authenticated;
create trigger profiles_creator_pipeline after insert or update of is_creator, instagram_url, tiktok_url, facebook_url
  on public.profiles for each row execute function public.profiles_creator_pipeline();

-- Everyone who already said Yes, oldest first so the earliest sign-up keeps a shared handle.
do $$
declare m uuid;
begin
  for m in select id from public.profiles where is_creator order by created_at, id loop
    perform public.creator_pipeline_link(m);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Admin functions (owner and moderators)
-- ---------------------------------------------------------------------------
-- Pick lists for the edit form: the brand list and approved areas.
create function public.admin_creator_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return jsonb_build_object(
    'brands', (select coalesce(jsonb_agg(jsonb_build_object('id', b.brand_id, 'name', b.name_en, 'name_ar', b.name_ar) order by b.name_en), '[]')
                 from public.food_brands b where b.status <> 'retired'),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'governorate', c.governorate) order by c.governorate, c.name), '[]')
                from public.communities c where c.kind = 'area' and c.status = 'approved'));
end;
$$;

create function public.admin_creator_pipeline(p_archived boolean default false)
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
           public.creator_follower_range(greatest(c.instagram_followers, c.tiktok_followers, c.facebook_followers, c.youtube_followers)),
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

-- Contacts and brand work for one creator.
create function public.admin_creator_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return jsonb_build_object(
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'on', k.contacted_on, 'channel', k.channel, 'direction', k.direction,
                   'note', k.note, 'by', coalesce('@' || s.username, s.display_name)) order by k.contacted_on desc, k.created_at desc), '[]')
                   from public.creator_contacts k left join public.profiles s on s.id = k.staff_id where k.creator_id = p_id),
    'brands', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'brand', coalesce(b.name_en, w.brand_text), 'typed', w.brand_text,
                 'brand_id', w.brand_id, 'year', w.year, 'kind', w.kind) order by w.year desc nulls last, w.created_at), '[]')
                 from public.creator_brand_work w left join public.food_brands b on b.brand_id = w.brand_id
                where w.creator_id = p_id and w.archived_at is null));
end;
$$;

-- Add (p_id null) or change a creator. p holds only the fields being saved; a key with null clears that field.
create function public.admin_save_creator(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.require_staff(array['owner', 'moderator']);
  r public.creator_pipeline;
  old public.creator_pipeline;
  h text; other text; plat text;
  handles text[];
  followers int[];
  i int;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save'; end if;
  if p_id is null then
    r.id := gen_random_uuid(); r.status := 'spotted'; r.niches := '{}'; r.share_with_brands := 'unknown';
    r.created_by := me; r.created_at := now(); r.updated_at := now();
  else
    select * into r from public.creator_pipeline where id = p_id for update;
    if not found then raise exception 'Creator not found'; end if;
  end if;
  old := r;

  if p ? 'display_name' then r.display_name := nullif(trim(p ->> 'display_name'), ''); end if;

  -- Handles: cleaned, and each one may exist only once in the whole list.
  handles := array[r.instagram_handle, r.tiktok_handle, r.facebook_handle, r.youtube_handle];
  followers := array[r.instagram_followers, r.tiktok_followers, r.facebook_followers, r.youtube_followers];
  for i in 1..4 loop
    plat := (array['instagram', 'tiktok', 'facebook', 'youtube'])[i];
    if p ? (plat || '_handle') then
      h := public.creator_handle(p ->> (plat || '_handle'));
      if h is null and nullif(trim(coalesce(p ->> (plat || '_handle'), '')), '') is not null then
        raise exception 'That % handle does not look right', initcap(plat);
      end if;
      if h is not null then
        execute format('select coalesce(c.display_name, pr.display_name, ''@'' || pr.username, ''another creator'') from public.creator_pipeline c
                          left join public.profiles pr on pr.id = c.member_id where c.%I = $1 and c.id <> $2', plat || '_handle')
          into other using h, r.id;
        if other is not null then raise exception 'The % handle @% is already in the list (%)', initcap(plat), h, other; end if;
      end if;
      handles[i] := h;
    end if;
    if p ? (plat || '_followers') then followers[i] := (nullif(trim(coalesce(p ->> (plat || '_followers'), '')), ''))::int; end if;
  end loop;
  r.instagram_handle := handles[1]; r.tiktok_handle := handles[2]; r.facebook_handle := handles[3]; r.youtube_handle := handles[4];
  r.instagram_followers := followers[1]; r.tiktok_followers := followers[2]; r.facebook_followers := followers[3]; r.youtube_followers := followers[4];

  -- A changed follower number is dated today unless a date was given.
  if p ? 'followers_checked_on' then
    r.followers_checked_on := (nullif(p ->> 'followers_checked_on', ''))::date;
  elsif row(r.instagram_followers, r.tiktok_followers, r.facebook_followers, r.youtube_followers)
        is distinct from row(old.instagram_followers, old.tiktok_followers, old.facebook_followers, old.youtube_followers) then
    r.followers_checked_on := current_date;
  end if;
  if r.followers_checked_on > current_date then raise exception 'The followers date cannot be in the future'; end if;

  if p ? 'status' then r.status := coalesce(nullif(p ->> 'status', ''), r.status); end if;
  if p ? 'niches' then
    r.niches := coalesce((select array_agg(distinct x order by x) from jsonb_array_elements_text(p -> 'niches') x), '{}');
  end if;
  if p ? 'area_id' then
    r.area_id := (nullif(p ->> 'area_id', ''))::uuid;
    if r.area_id is not null and not exists (select 1 from public.communities where id = r.area_id and kind = 'area' and status = 'approved') then
      raise exception 'Pick an area from the list';
    end if;
  end if;
  if p ? 'best_channel' then r.best_channel := nullif(p ->> 'best_channel', ''); end if;
  if p ? 'contact_phone' then r.contact_phone := nullif(regexp_replace(coalesce(p ->> 'contact_phone', ''), '[\s()-]', '', 'g'), ''); end if;
  if p ? 'contact_email' then r.contact_email := nullif(lower(trim(p ->> 'contact_email')), ''); end if;
  if p ? 'found_via' then r.found_via := nullif(p ->> 'found_via', ''); end if;
  if p ? 'share_with_brands' then
    r.share_with_brands := coalesce(nullif(p ->> 'share_with_brands', ''), 'unknown');
    if r.share_with_brands = 'unknown' then r.share_answer_on := null;
    elsif r.share_with_brands is distinct from old.share_with_brands then r.share_answer_on := current_date; end if;
  end if;
  if p ? 'next_follow_up_on' then r.next_follow_up_on := (nullif(p ->> 'next_follow_up_on', ''))::date; end if;
  if p ? 'notes' then r.notes := nullif(trim(p ->> 'notes'), ''); end if;

  if r.member_id is null and r.display_name is null and r.instagram_handle is null and r.tiktok_handle is null
     and r.facebook_handle is null and r.youtube_handle is null then
    raise exception 'Add a name or at least one handle';
  end if;

  -- One write, so the change history shows one before/after per save.
  if p_id is null then
    insert into public.creator_pipeline select r.*;
  elsif r is distinct from old then
    update public.creator_pipeline c set
      display_name = r.display_name, instagram_handle = r.instagram_handle, tiktok_handle = r.tiktok_handle,
      facebook_handle = r.facebook_handle, youtube_handle = r.youtube_handle,
      instagram_followers = r.instagram_followers, tiktok_followers = r.tiktok_followers,
      facebook_followers = r.facebook_followers, youtube_followers = r.youtube_followers,
      followers_checked_on = r.followers_checked_on, status = r.status, niches = r.niches, area_id = r.area_id,
      best_channel = r.best_channel, contact_phone = r.contact_phone, contact_email = r.contact_email, found_via = r.found_via,
      share_with_brands = r.share_with_brands, share_answer_on = r.share_answer_on, next_follow_up_on = r.next_follow_up_on, notes = r.notes
     where c.id = r.id;
  end if;

  perform public.log_admin_action(case when p_id is null then 'creator_added' else 'creator_updated' end, 'creator', r.id::text, null, p - 'notes');
  return r.id;
exception
  when unique_violation then raise exception 'That handle is already in the list';
  when check_violation or not_null_violation then raise exception 'One of the values is not allowed (%).', sqlerrm;
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'A number or date is not valid';
end;
$$;

create function public.admin_set_creator_archived(p_id uuid, p_archived boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  update public.creator_pipeline set archived_at = case when p_archived then coalesce(archived_at, now()) end where id = p_id;
  if not found then raise exception 'Creator not found'; end if;
  perform public.log_admin_action(case when p_archived then 'creator_archived' else 'creator_restored' end, 'creator', p_id::text, p_reason);
end;
$$;

-- Logs one reach-out or reply. A first reach-out moves "Spotted" to "Contacted"; a reply moves it to "Replied".
create function public.admin_add_creator_contact(p_id uuid, p_channel text, p_direction text default 'we_reached_out',
                                                 p_on date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_staff(array['owner', 'moderator']);
        v uuid;
begin
  if not exists (select 1 from public.creator_pipeline where id = p_id) then raise exception 'Creator not found'; end if;
  if p_on is not null and p_on > current_date then raise exception 'The date cannot be in the future'; end if;
  insert into public.creator_contacts (creator_id, contacted_on, channel, direction, note, staff_id)
  values (p_id, coalesce(p_on, current_date), p_channel, coalesce(p_direction, 'we_reached_out'), nullif(trim(p_note), ''), me)
  returning id into v;
  update public.creator_pipeline set status = case
           when coalesce(p_direction, 'we_reached_out') = 'they_replied' and status in ('spotted', 'contacted') then 'replied'
           when status = 'spotted' then 'contacted' else status end
   where id = p_id;
  return v;
exception when check_violation then raise exception 'Pick how you reached out from the list';
end;
$$;

-- Adds one piece of past brand work. A picked brand links directly; typed text is matched to the brand list by name.
create function public.admin_add_creator_brand(p_id uuid, p_brand_text text, p_kind text, p_year int default null, p_brand_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_staff(array['owner', 'moderator']);
        t text := trim(coalesce(p_brand_text, ''));
        b text := nullif(p_brand_id, '');
        m text;
        found_ids text[];
        v uuid;
begin
  if not exists (select 1 from public.creator_pipeline where id = p_id) then raise exception 'Creator not found'; end if;
  if b is not null then
    if not exists (select 1 from public.food_brands where brand_id = b) then raise exception 'Brand not found'; end if;
    m := 'picked';
    if t = '' then select name_en into t from public.food_brands where brand_id = b; end if;
  elsif t <> '' then
    -- Only a single, clear match counts; anything else keeps the typed text for review.
    select array_agg(distinct x.brand_id) into found_ids from (
      select fb.brand_id from public.food_brands fb where fb.status <> 'retired' and (lower(fb.name_en) = lower(t) or fb.name_ar = t)
      union all
      select a.brand_id from public.food_brand_aliases a join public.food_brands fb on fb.brand_id = a.brand_id
       where fb.status <> 'retired' and (a.normalized_key = lower(t) or lower(a.display_text) = lower(t))
    ) x;
    if cardinality(found_ids) = 1 then b := found_ids[1]; m := 'name'; end if;
  end if;
  if t = '' then raise exception 'Type or pick the brand'; end if;
  insert into public.creator_brand_work (creator_id, brand_text, brand_id, brand_match, year, kind, created_by)
  values (p_id, t, b, m, p_year, p_kind, me) returning id into v;
  return v;
exception when check_violation then raise exception 'Check the year and the kind of work';
end;
$$;

create function public.admin_archive_creator_brand(p_work_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  update public.creator_brand_work set archived_at = coalesce(archived_at, now()) where id = p_work_id;
  if not found then raise exception 'Not found'; end if;
end;
$$;

-- Owner downloads. p_brand_safe = true gives only creators who said yes to being shared with brands, and leaves out
-- contact details, notes and our follow-up dates. Every download is logged.
create function public.admin_export_creator_pipeline(p_brand_safe boolean default true)
returns table (name text, username text, status text, niches text, area text, governorate text,
               instagram text, instagram_followers int, tiktok text, tiktok_followers int,
               facebook text, facebook_followers int, youtube text, youtube_followers int,
               biggest_range text, followers_checked_on date, past_brand_work text, posts_on_tabkheen int, followers_on_tabkheen int,
               share_with_brands text, email text, contact_phone text, contact_email text, best_channel text, found_via text,
               last_contact_on date, next_follow_up_on date, notes text)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  perform public.log_admin_action('data_exported', 'creator_pipeline', case when p_brand_safe then 'brand_safe' else 'full' end, null);
  return query
    select l.name, l.username, l.status, array_to_string(l.niches, ', '), l.area, l.governorate,
           l.instagram_handle, l.instagram_followers, l.tiktok_handle, l.tiktok_followers,
           l.facebook_handle, l.facebook_followers, l.youtube_handle, l.youtube_followers,
           l.biggest_range, l.followers_checked_on, l.brand_work, l.posts, l.followers_here,
           l.share_with_brands,
           case when p_brand_safe then null else l.email end,
           case when p_brand_safe then null else l.contact_phone end,
           case when p_brand_safe then null else l.contact_email end,
           case when p_brand_safe then null else l.best_channel end,
           case when p_brand_safe then null else l.found_via end,
           case when p_brand_safe then null else l.last_contact_on end,
           case when p_brand_safe then null else l.next_follow_up_on end,
           case when p_brand_safe then null else l.notes end
      from public.admin_creator_pipeline(false) l
     where not p_brand_safe or l.share_with_brands = 'yes';
end;
$$;

revoke execute on function public.creator_handle(text), public.creator_follower_range(int) from public, anon;
grant execute on function public.creator_handle(text), public.creator_follower_range(int) to authenticated;
revoke execute on function public.creator_no_delete(), public.creator_pipeline_touch() from public, anon, authenticated;
revoke execute on function public.admin_creator_options(), public.admin_creator_pipeline(boolean), public.admin_creator_detail(uuid),
  public.admin_save_creator(uuid, jsonb), public.admin_set_creator_archived(uuid, boolean, text),
  public.admin_add_creator_contact(uuid, text, text, date, text), public.admin_add_creator_brand(uuid, text, text, int, text),
  public.admin_archive_creator_brand(uuid), public.admin_export_creator_pipeline(boolean)
  from public, anon;
grant execute on function public.admin_creator_options(), public.admin_creator_pipeline(boolean), public.admin_creator_detail(uuid),
  public.admin_save_creator(uuid, jsonb), public.admin_set_creator_archived(uuid, boolean, text),
  public.admin_add_creator_contact(uuid, text, text, date, text), public.admin_add_creator_brand(uuid, text, text, int, text),
  public.admin_archive_creator_brand(uuid), public.admin_export_creator_pipeline(boolean)
  to authenticated;
