-- Deleted accounts: one record per account that goes, whoever deletes it (the member, staff, or the Supabase dashboard).
-- * What we learn from stays: the reason, the group they belonged to, how long they stayed and what they did.
-- * What identifies them (name, email, phone, message texts) is erased after 90 days, here and in the change history.
-- * A scrambled code of the email, phone and Google/Apple account tells us when the same person comes back. It is made with
--   a secret key that never leaves the database, cannot be read back, and is removed after 24 months.
-- Founder, 2026-12-26.

-- The key for the scrambled codes. Made here, once, at random. Nobody but the database itself can read it.
create table public.return_key (
  one boolean primary key default true check (one),
  secret bytea not null
);
insert into public.return_key (secret)
  values (sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')));
alter table public.return_key enable row level security;
revoke all on public.return_key from public, anon, authenticated, service_role;

create table public.deleted_accounts (
  member_id uuid primary key,                       -- the old account id: links to the change history, never to a live account
  deleted_at timestamptz not null default now(),
  deleted_by text not null check (deleted_by in ('member', 'staff', 'system')),
  staff_id uuid references public.profiles (id) on delete set null,
  reason_code text,                                 -- from a fixed list, see public.deletion_reason_code() and the app’s leaving question
  staff_note text,                                  -- free text staff wrote; erased with the personal details
  -- the group they belonged to
  area_id uuid, area text, governorate text, country_code text, gender text, age_group text, lang text, loves text,
  heard_from text, source text, via text, household_size smallint, platform text, app_version text,
  is_creator boolean, was_critic boolean, was_verified boolean, was_tester boolean not null default false,
  was_suspended boolean, was_banned boolean, finished_signup boolean,
  -- how they used the app
  joined_at timestamptz, last_active_at timestamptz, days_stayed int,
  posts int, stories int, comments int, likes_given int, likes_received int, followers int, following int, communities int,
  warnings int, reports_against int,
  -- who they were: erased after 90 days
  person jsonb,
  creator_id uuid,
  ticket_ids uuid[],
  erased_at timestamptz,
  -- coming back
  codes text[] not null default '{}',
  returned_id uuid references public.profiles (id) on delete set null,
  returned_at timestamptz,
  returned_by text check (returned_by in ('account', 'email', 'phone'))
);
create index deleted_accounts_at on public.deleted_accounts (deleted_at desc);
create index deleted_accounts_codes on public.deleted_accounts using gin (codes);
alter table public.deleted_accounts enable row level security;
revoke all on public.deleted_accounts from public, anon, authenticated;

create function public.age_group(p_birth_year int, p_on timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case when p_birth_year is null then null
              when a < 18 then 'Under 18' when a < 25 then '18 to 24' when a < 35 then '25 to 34'
              when a < 45 then '35 to 44' when a < 55 then '45 to 54' else '55 and over' end
    from (select extract(year from p_on at time zone 'Africa/Cairo')::int - p_birth_year as a) x;
$$;

-- Staff pick the reason from a list in the admin; the text arrives as "Label" or "Label: note".
create function public.deletion_reason_code(p_text text) returns text
language sql immutable set search_path = '' as $$
  select case lower(btrim(split_part(coalesce(p_text, ''), ':', 1)))
           when 'test account' then 'test_account' when 'spam or fake' then 'spam_or_fake' when 'duplicate account' then 'duplicate'
           when 'broke the rules' then 'broke_rules' when 'the member asked us' then 'member_asked' else 'staff_other' end;
$$;

-- One scrambled code. p_kind keeps an email and a phone from ever giving the same code.
create function public.return_code(p_kind text, p_value text) returns text
language sql stable security definer set search_path = '' as $$
  select left(p_kind, 1) || ':' || encode(sha256(k.secret || sha256(k.secret || convert_to(p_kind || '|' || p_value, 'UTF8'))), 'hex')
    from public.return_key k where nullif(p_value, '') is not null;
$$;

-- Every code of one person. Gmail ignores dots and anything after a plus, so we do too.
create function public.return_codes(p_id uuid, p_email text, p_phones text[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text; v_out text[] := '{}'; v_more text[]; v_phone text;
begin
  if v_email like '%@%' then
    v_name := split_part(split_part(v_email, '@', 1), '+', 1);
    if split_part(v_email, '@', 2) in ('gmail.com', 'googlemail.com') then v_email := replace(v_name, '.', '') || '@gmail.com';
    else v_email := v_name || '@' || split_part(v_email, '@', 2); end if;
    v_out := v_out || public.return_code('email', v_email);
  end if;
  foreach v_phone in array coalesce(p_phones, '{}') loop
    v_phone := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
    if char_length(v_phone) >= 8 then v_out := v_out || public.return_code('phone', v_phone); end if;
  end loop;
  if p_id is not null and to_regclass('auth.identities') is not null then
    execute 'select array_agg(public.return_code(''account'', provider || ''|'' || provider_id)) from auth.identities where user_id = $1 and provider in (''google'', ''apple'')'
      into v_more using p_id;
    v_out := v_out || coalesce(v_more, '{}');
  end if;
  return array(select distinct c from unnest(v_out) c where c is not null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Keep the record at the moment an account goes. On auth.users, so no way of deleting can skip it.
-- If anything here fails the deletion still goes through (Apple and Google require it) and a bare record is kept.
-- ---------------------------------------------------------------------------
create function public.keep_deleted_account() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  v_by text := case when auth.uid() is null then 'system' when auth.uid() = old.id then 'member' else 'staff' end;
  v_reason text; v_code text;
begin
  -- A support conversation needs a member or a contact; without this a member who ever wrote to support could not be deleted.
  update public.support_tickets set contact = coalesce(nullif(btrim(left(coalesce(old.email::text, old.phone::text), 200)), ''), 'Deleted account')
   where user_id = old.id and contact is null;

  select * into p from public.profiles where id = old.id;
  if v_by = 'member' then
    select e.value into v_code from public.app_events e
     where e.user_id = old.id and e.event = 'delete_reason' and e.created_at > now() - interval '1 hour' order by e.created_at desc limit 1;
  else
    select a.reason into v_reason from public.admin_actions a
     where a.action = 'member_deleted' and a.target_id = old.id::text order by a.id desc limit 1;
    v_code := case when v_by = 'staff' then public.deletion_reason_code(v_reason) end;
  end if;

  insert into public.deleted_accounts (member_id, deleted_by, staff_id, reason_code, staff_note, area_id, area, governorate, country_code, gender, age_group,
      lang, loves, heard_from, source, via, household_size, platform, app_version, is_creator, was_critic, was_verified, was_tester, was_suspended, was_banned,
      finished_signup, joined_at, last_active_at, days_stayed, posts, stories, comments, likes_given, likes_received, followers, following, communities,
      warnings, reports_against, person, creator_id, ticket_ids, codes)
  select old.id, v_by, case when v_by = 'staff' then auth.uid() end, v_code, v_reason, p.area_id, p.area, p.governorate, p.country_code, p.gender,
      public.age_group(p.birth_year, now()), p.lang, p.loves, p.heard_from,
      coalesce(p.signup_source ->> 'utm_source', case when p.signup_source ? 'ref' then 'invite' else 'direct' end),
      case when p.signup_source ->> 'via' = 'web' then 'website' else 'app' end, p.household_size, ev.platform, ev.app_version,
      p.is_creator, p.critic_at is not null, p.verified_at is not null, coalesce(p.is_tester, false), p.suspended_at is not null, p.banned_at is not null,
      p.username is not null and p.governorate is not null, p.created_at, ev.last_at, greatest(0, extract(day from now() - p.created_at)::int),
      (select count(*) from public.posts x where x.author_id = old.id and x.kind <> 'story'), (select count(*) from public.posts x where x.author_id = old.id and x.kind = 'story'),
      (select count(*) from public.comments x where x.author_id = old.id), (select count(*) from public.likes x where x.user_id = old.id),
      (select count(*) from public.likes x join public.posts y on y.id = x.post_id where y.author_id = old.id and x.user_id <> old.id),
      (select count(*) from public.follows x where x.followee_id = old.id), (select count(*) from public.follows x where x.follower_id = old.id),
      (select count(*) from public.community_members x where x.user_id = old.id), (select count(*) from public.member_warnings x where x.member_id = old.id),
      (select count(*) from public.reports x where x.profile_id = old.id or x.post_id in (select id from public.posts where author_id = old.id)),
      jsonb_strip_nulls(jsonb_build_object('username', p.username, 'display_name', p.display_name, 'email', old.email::text, 'phone', coalesce(p.whatsapp, old.phone::text),
        'instagram_url', p.instagram_url, 'tiktok_url', p.tiktok_url, 'facebook_url', p.facebook_url, 'suspended_reason', p.suspended_reason,
        'notes', (select jsonb_agg(jsonb_build_object('at', n.created_at, 'by', s.username, 'text', n.body) order by n.created_at)
                    from public.member_notes n left join public.profiles s on s.id = n.author_id where n.member_id = old.id),
        'warnings', (select jsonb_agg(jsonb_build_object('at', w.created_at, 'by', s.username, 'text', w.message) order by w.created_at)
                    from public.member_warnings w left join public.profiles s on s.id = w.issued_by where w.member_id = old.id))),
      (select c.id from public.creator_pipeline c where c.member_id = old.id),
      (select array_agg(t.id) from public.support_tickets t where t.user_id = old.id),
      public.return_codes(old.id, old.email::text, array[p.whatsapp, old.phone::text])
    from (select (array_agg(e.platform order by e.created_at desc) filter (where e.platform is not null))[1] as platform,
                 (array_agg(e.app_version order by e.created_at desc) filter (where e.app_version is not null))[1] as app_version,
                 max(e.created_at) as last_at
            from public.app_events e where e.user_id = old.id) ev
  on conflict (member_id) do nothing;
  return old;
exception when others then
  raise warning 'keep_deleted_account: %', sqlerrm;
  update public.support_tickets set contact = 'Deleted account' where user_id = old.id and contact is null;
  insert into public.deleted_accounts (member_id, deleted_by) values (old.id, v_by) on conflict (member_id) do nothing;
  return old;
end;
$$;
create trigger keep_deleted_account before delete on auth.users for each row execute function public.keep_deleted_account();

-- ---------------------------------------------------------------------------
-- Coming back: checked when someone signs up, sets their username, or adds their number. Never blocks the sign-up.
-- ---------------------------------------------------------------------------
create function public.match_returned(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_codes text[]; v_joined timestamptz;
begin
  if not exists (select 1 from public.deleted_accounts where returned_id is null and returned_at is null) then return; end if;
  select public.return_codes(u.id, u.email::text, array[p.whatsapp, u.phone::text]), p.created_at into v_codes, v_joined
    from auth.users u join public.profiles p on p.id = u.id where u.id = p_id;
  if coalesce(cardinality(v_codes), 0) = 0 then return; end if;
  update public.deleted_accounts d
     set returned_id = p_id, returned_at = v_joined,
         returned_by = (select case min(case left(c, 1) when 'a' then 1 when 'e' then 2 else 3 end) when 1 then 'account' when 2 then 'email' else 'phone' end
                          from unnest(d.codes) c where c = any (v_codes))
   where d.codes && v_codes and d.returned_at is null and d.deleted_at <= v_joined and d.member_id <> p_id;
end;
$$;

create function public.profiles_match_returned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.match_returned(new.id);
  return null;
exception when others then
  raise warning 'match_returned: %', sqlerrm;
  return null;
end;
$$;
create trigger profiles_match_returned after insert or update of username, whatsapp on public.profiles for each row execute function public.profiles_match_returned();

-- ---------------------------------------------------------------------------
-- Every line of the change history about one member: what they did and what was done to their records.
-- p_own: only their own records. Erasing uses that, so a staff member who leaves does not take other people's history along.
-- ---------------------------------------------------------------------------
create function public.member_audit_ids(p_id uuid, p_own boolean default false) returns setof bigint
language sql stable security definer set search_path = '' as $$
  with mine as (
    select a.id, a.table_name, a.row_id from public.audit_log a
     where (a.actor_id = p_id and not p_own) or (a.table_name = 'profiles' and a.row_id = p_id::text)
        or exists (select 1 from jsonb_each_text(coalesce(a.new_data, a.old_data)) f where (f.key ~ '_id$' or f.key = 'requested_by' or (f.key ~ '_by$' and not p_own)) and f.value = p_id::text)
  )
  select id from mine
  union
  select a.id from public.audit_log a join mine m on m.table_name = 'messages' and coalesce(a.new_data, a.old_data) ->> 'message_id' = m.row_id where a.table_name = 'deleted_messages'
  union
  select a.id from public.audit_log a join mine m on m.table_name = 'posts' and coalesce(a.new_data, a.old_data) ->> 'post_id' = m.row_id where a.table_name = 'post_media';
$$;

-- Erase everything that identifies one deleted member. The groups, numbers and reason stay.
create function public.erase_deleted_account(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.deleted_accounts;
  v_keys constant text[] := array['username', 'display_name', 'avatar_path', 'bio', 'whatsapp', 'phone', 'instapay_handle', 'inviter_name', 'heard_detail',
    'last_lat', 'last_lng', 'lat', 'lng', 'instagram_url', 'facebook_url', 'tiktok_url', 'area_raw', 'suspended_reason', 'signup_source', 'birth_year',
    'body', 'original_body', 'caption', 'recipe', 'payment_reference', 'media_path', 'path', 'reason', 'removed_reason', 'cancel_reason', 'label', 'address', 'directions', 'note', 'notes', 'comment',
    'instagram_handle', 'tiktok_handle', 'facebook_handle', 'youtube_handle', 'contact_phone', 'contact_email'];
begin
  select * into d from public.deleted_accounts where member_id = p_id for update;
  if d.member_id is null then raise exception 'deleted account not found'; end if;
  if d.erased_at is not null then return; end if;

  -- Their row in the creators list, unless they came back and it is theirs again.
  update public.creator_pipeline set display_name = null, instagram_handle = null, tiktok_handle = null, facebook_handle = null, youtube_handle = null,
         contact_phone = null, contact_email = null, notes = null, archived_at = coalesce(archived_at, now())
   where id = d.creator_id and member_id is null;
  if found then update public.creator_contacts set note = null where creator_id = d.creator_id and note is not null; end if;

  update public.audit_log a
     set old_data = a.old_data - v_keys, new_data = a.new_data - v_keys
   where a.id in (select public.member_audit_ids(p_id, true))
      or (d.creator_id is not null and not exists (select 1 from public.creator_pipeline c where c.id = d.creator_id and c.member_id is not null)
          and ((a.table_name = 'creator_pipeline' and a.row_id = d.creator_id::text)
            or (a.table_name = 'creator_contacts' and coalesce(a.new_data, a.old_data) ->> 'creator_id' = d.creator_id::text)));
  update public.admin_actions set reason = null, details = details - array['username', 'display_name', 'email', 'phone']
   where target_id = p_id::text;
  update public.support_messages set body = '[erased]' where ticket_id = any (d.ticket_ids);
  update public.support_tickets set subject = '[erased]', contact = 'Deleted account' where id = any (d.ticket_ids);
  update public.deleted_accounts set person = null, staff_note = null, erased_at = now() where member_id = p_id;
end;
$$;

create function public.erase_old_deleted_accounts() returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in select member_id from public.deleted_accounts where erased_at is null and deleted_at < now() - interval '90 days' loop
    begin
      perform public.erase_deleted_account(v_id);
    exception when others then raise warning 'erase_deleted_account %: %', v_id, sqlerrm;
    end;
  end loop;
  update public.deleted_accounts set codes = '{}' where codes <> '{}' and deleted_at < now() - interval '24 months';
end;
$$;
select cron.schedule('erase-deleted-accounts', '40 2 * * *', 'select public.erase_old_deleted_accounts()');

-- ---------------------------------------------------------------------------
-- Photos of a deleted member: the owner may remove what is left in their folder.
-- ---------------------------------------------------------------------------
create function public.is_deleted_folder(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.staff_role() = 'owner'
     and exists (select 1 from public.deleted_accounts d where d.member_id::text = split_part(p_name, '/', 1))
     and not exists (select 1 from auth.users u where u.id::text = split_part(p_name, '/', 1));
$$;
create policy "owner sees deleted member folders" on storage.objects for select to authenticated using (bucket_id = 'media' and public.is_deleted_folder(name));
create policy "owner clears deleted member folders" on storage.objects for delete to authenticated using (bucket_id = 'media' and public.is_deleted_folder(name));

create function public.admin_deleted_photos(p_ids uuid[]) returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  return query select o.name from storage.objects o join unnest(p_ids) i on o.name like i::text || '/%'
    where o.bucket_id = 'media' and public.is_deleted_folder(o.name) limit 1000;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create function public.admin_deleted_accounts(p_days int default null, p_limit int default 500) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return coalesce((select jsonb_agg(to_jsonb(d) - 'codes' - 'ticket_ids' - 'staff_id' || jsonb_build_object(
      'staff', s.username, 'returned_username', r.username,
      'came_back_before', (select count(*) from public.deleted_accounts x where x.returned_id = d.member_id)) order by d.deleted_at desc)
    from (select * from public.deleted_accounts x where p_days is null or x.deleted_at > now() - make_interval(days => p_days)
           order by x.deleted_at desc limit least(greatest(p_limit, 1), 1000)) d
    left join public.profiles s on s.id = d.staff_id left join public.profiles r on r.id = d.returned_id), '[]'::jsonb);
end;
$$;

-- One person's full story, newest first, plus what staff did.
create function public.admin_deleted_account(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return jsonb_build_object(
    'staff_actions', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'by', p.username, 'action', a.action, 'reason', a.reason) order by a.id desc)
        from public.admin_actions a left join public.profiles p on p.id = a.actor_id where a.target_id = p_id::text), '[]'::jsonb),
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'table_name', a.table_name, 'action', a.action, 'by_member', a.actor_id = p_id,
          'old_data', a.old_data, 'new_data', a.new_data) order by a.id desc)
        from (select * from public.audit_log l where l.id in (select public.member_audit_ids(p_id)) order by l.id desc limit 300) a), '[]'::jsonb),
    'photos', (select count(*) from storage.objects o where o.bucket_id = 'media' and o.name like p_id::text || '/%'));
end;
$$;

-- Why people leave, by group. "now" is how many members the group has today, so 3 of 5 leaving stands out from 3 of 100. Testers are left out.
create function public.admin_deleted_reasons(p_by text, p_days int default 365, p_who text default 'member')
returns table (label text, reason_code text, gone int, came_back int, members_now int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  if p_by not in ('all', 'area', 'governorate', 'gender', 'age_group', 'heard_from', 'source', 'loves', 'creator', 'stay', 'platform') then raise exception 'unknown group'; end if;
  return query
    with g as (
      select case p_by when 'all' then 'Everyone' when 'area' then d.area when 'governorate' then d.governorate when 'gender' then d.gender when 'age_group' then d.age_group
               when 'heard_from' then d.heard_from when 'source' then d.source when 'loves' then d.loves when 'platform' then d.platform
               when 'creator' then case when d.is_creator then 'creator' when d.is_creator = false then 'not_creator' end
               when 'stay' then case when d.days_stayed < 1 then 'first_day' when d.days_stayed < 7 then 'first_week' when d.days_stayed < 30 then 'first_month' when d.days_stayed < 90 then 'to_3_months' when d.days_stayed is not null then 'longer' end
             end as lab, coalesce(d.reason_code, 'not_said') as rc, d.returned_at
        from public.deleted_accounts d
       where not d.was_tester and d.deleted_at > now() - make_interval(days => p_days) and (p_who = 'all' or d.deleted_by = p_who)
    ), n as (
      select case p_by when 'all' then 'Everyone' when 'area' then p.area when 'governorate' then p.governorate when 'gender' then p.gender when 'age_group' then public.age_group(p.birth_year, now())
               when 'heard_from' then p.heard_from when 'loves' then p.loves
               when 'source' then coalesce(p.signup_source ->> 'utm_source', case when p.signup_source ? 'ref' then 'invite' else 'direct' end)
               when 'creator' then case when p.is_creator then 'creator' else 'not_creator' end end as lab, count(*)::int as c
        from public.profiles p where not p.is_tester group by 1
    )
    select coalesce(g.lab, 'not_known'), g.rc, count(*)::int, count(g.returned_at)::int, case when p_by not in ('stay', 'platform') then coalesce(max(n.c), 0) end
      from g left join n on n.lab is not distinct from g.lab group by 1, 2 order by 3 desc, 1;
end;
$$;

-- Erase now, for someone who asks us not to wait 90 days.
create function public.admin_erase_deleted(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  perform public.erase_deleted_account(p_id);
  perform public.log_admin_action('deleted_account_erased', 'deleted_account', p_id::text, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Accounts deleted before today: filled in from the change history (which started on 5 Nov 2026) and the action log.
-- Numbers of posts, likes and so on were not kept then and stay empty.
-- ---------------------------------------------------------------------------
insert into public.deleted_accounts (member_id, deleted_at, deleted_by, staff_id, reason_code, staff_note, area_id, area, governorate, country_code, gender, age_group, lang, loves,
    heard_from, source, via, household_size, is_creator, was_critic, was_verified, was_tester, was_suspended, was_banned, finished_signup, joined_at, days_stayed, person, codes)
select a.row_id::uuid, a.at, case when a.actor_id is null then 'system' when a.actor_id::text = a.row_id then 'member' else 'staff' end,
    (select p.id from public.profiles p where p.id = a.actor_id and a.actor_id::text <> a.row_id),
    case when x.id is not null then public.deletion_reason_code(x.reason) end, x.reason,
    (o ->> 'area_id')::uuid, o ->> 'area', o ->> 'governorate', o ->> 'country_code', o ->> 'gender', public.age_group((o ->> 'birth_year')::int, a.at), o ->> 'lang', o ->> 'loves',
    o ->> 'heard_from', coalesce(o -> 'signup_source' ->> 'utm_source', case when o -> 'signup_source' ? 'ref' then 'invite' else 'direct' end),
    case when o -> 'signup_source' ->> 'via' = 'web' then 'website' else 'app' end, (o ->> 'household_size')::smallint, (o ->> 'is_creator')::boolean,
    o ->> 'critic_at' is not null, o ->> 'verified_at' is not null, coalesce((o ->> 'is_tester')::boolean, false), o ->> 'suspended_at' is not null, o ->> 'banned_at' is not null,
    o ->> 'username' is not null and o ->> 'governorate' is not null, (o ->> 'created_at')::timestamptz, greatest(0, extract(day from a.at - (o ->> 'created_at')::timestamptz)::int),
    jsonb_strip_nulls(jsonb_build_object('username', o ->> 'username', 'display_name', o ->> 'display_name', 'email', x.details ->> 'email', 'phone', o ->> 'whatsapp')),
    public.return_codes(null, x.details ->> 'email', array[o ->> 'whatsapp'])
  from public.audit_log a cross join lateral (select a.old_data as o) z
  left join lateral (select t.id, t.reason, t.details from public.admin_actions t where t.action = 'member_deleted' and t.target_id = a.row_id order by t.id desc limit 1) x on true
 where a.table_name = 'profiles' and a.action = 'DELETE' and not exists (select 1 from auth.users u where u.id::text = a.row_id)
on conflict (member_id) do nothing;
select public.match_returned(p.id) from public.profiles p where p.created_at >= (select min(deleted_at) from public.deleted_accounts);

-- ---------------------------------------------------------------------------
-- The privacy policy says exactly this. Only the "how long we keep it" paragraph changes.
-- ---------------------------------------------------------------------------
update public.app_pages set
  body_en = replace(body_en,
    'For as long as you keep your account. When you delete your account, we remove your sign-in, profile, photos, posts, comments, messages and orders. Combined statistics that no longer identify anyone may stay.',
    'For as long as you keep your account. When you delete your account, your sign-in, profile, photos, posts, comments and messages leave the app right away. We keep a private copy of your details for up to 90 days, seen only by our team, to handle complaints and abuse, and then erase what identifies you: your name, email, phone number and the text of your messages, posts and comments. We keep the reason you left and general facts such as your area, age group and how long you were a member, to improve the app. For up to 24 months we also keep a scrambled code made from your email, phone number and sign-in account. It cannot be turned back into them; we use it only to know if you come back. You can ask us to erase your details sooner.'),
  body_ar = replace(body_ar, 'طالما حسابك موجود. عند حذف حسابك نحذف تسجيل دخولك وملفك وصورك ومنشوراتك وتعليقاتك ورسائلك وطلباتك. قد تبقى الإحصاءات المجمّعة التي لا تدل على أي شخص.', 'طالما أن حسابك موجود. عندما تحذف حسابك، يختفي من التطبيق فوراً تسجيل دخولك وملفك وصورك ومنشوراتك وتعليقاتك ورسائلك. نحتفظ بنسخة خاصة من بياناتك لمدة تصل إلى 90 يوماً، يراها فريقنا فقط، للتعامل مع الشكاوى وإساءة الاستخدام، ثم نمحو ما يعرّف بك: اسمك وبريدك ورقم هاتفك ونص رسائلك ومنشوراتك وتعليقاتك. نحتفظ بسبب مغادرتك ومعلومات عامة مثل منطقتك وفئتك العمرية ومدة عضويتك لتحسين التطبيق. ونحتفظ أيضاً لمدة تصل إلى 24 شهراً برمز مشفّر مأخوذ من بريدك ورقم هاتفك وحساب تسجيل الدخول. لا يمكن استرجاع بياناتك منه، ونستخدمه فقط لنعرف إن عدت إلينا. يمكنك أن تطلب منا محو بياناتك قبل ذلك.')
 where slug = 'privacy';

revoke execute on function public.age_group(int, timestamptz), public.deletion_reason_code(text), public.return_code(text, text), public.return_codes(uuid, text, text[]),
  public.keep_deleted_account(), public.match_returned(uuid), public.profiles_match_returned(), public.member_audit_ids(uuid, boolean), public.erase_deleted_account(uuid),
  public.erase_old_deleted_accounts() from public, anon, authenticated;
revoke execute on function public.is_deleted_folder(text), public.admin_deleted_photos(uuid[]), public.admin_deleted_accounts(int, int), public.admin_deleted_account(uuid),
  public.admin_deleted_reasons(text, int, text), public.admin_erase_deleted(uuid) from public, anon;
grant execute on function public.is_deleted_folder(text), public.admin_deleted_photos(uuid[]), public.admin_deleted_accounts(int, int), public.admin_deleted_account(uuid),
  public.admin_deleted_reasons(text, int, text), public.admin_erase_deleted(uuid) to authenticated;
