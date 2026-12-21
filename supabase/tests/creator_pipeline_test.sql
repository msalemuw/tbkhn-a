-- Behaviour checks for 0110_creator_pipeline.sql. Every check raises on failure.
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id, email) values
  ('c1100000-0000-0000-0000-000000000001', 'cp-owner@example.com'),
  ('c1100000-0000-0000-0000-000000000002', 'cp-member@example.com'),
  ('c1100000-0000-0000-0000-000000000003', 'cp-creator@example.com'),
  ('c1100000-0000-0000-0000-000000000004', 'cp-support@example.com');
-- New auth users get a profile on their own.
insert into public.profiles (id) select id from auth.users where id::text like 'c1100000-%' on conflict do nothing;
update public.profiles set username = 'cp_' || split_part(split_part(u.email, '@', 1), '-', 2), display_name = initcap(split_part(split_part(u.email, '@', 1), '-', 2))
  from auth.users u where u.id = profiles.id and u.id::text like 'c1100000-%' and u.id <> 'c1100000-0000-0000-0000-000000000003';
insert into public.admin_staff (user_id, role) values
  ('c1100000-0000-0000-0000-000000000001', 'owner'),
  ('c1100000-0000-0000-0000-000000000004', 'support');
insert into public.communities (id, name, kind, governorate, status) values
  ('c1100000-0000-0000-0000-0000000000a1', 'CP Area', 'area', 'Giza', 'approved'),
  ('c1100000-0000-0000-0000-0000000000a2', 'CP Compound', 'compound', 'Giza', 'approved');
insert into public.food_brands (brand_id, name_en, name_ar) values ('cp_brand_juh', 'CP Juhayna', 'جهينة سي بي')
  on conflict do nothing;

set role authenticated;

-- members and support staff cannot read or use the pipeline
select set_config('request.jwt.claim.sub', 'c1100000-0000-0000-0000-000000000002', false);
do $$
begin
  begin perform * from public.creator_pipeline; raise exception 'FAIL: member read the table';
  exception when insufficient_privilege then null; end;
  begin perform * from public.admin_creator_pipeline(); raise exception 'FAIL: member listed creators';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub', 'c1100000-0000-0000-0000-000000000004', false);
do $$
begin
  begin perform public.admin_save_creator(null, '{"display_name":"x"}'); raise exception 'FAIL: support saved';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;

-- the owner adds a reached-out creator, edits followers, logs contact and brand work
select set_config('request.jwt.claim.sub', 'c1100000-0000-0000-0000-000000000001', false);
create temp table ids (k text primary key, id uuid);
do $$
declare c uuid; r record;
begin
  c := public.admin_save_creator(null, '{"display_name":"Prospect One","instagram_handle":"https://www.instagram.com/Prospect.One?igsh=1","instagram_followers":"125000","niches":["baking_desserts","healthy"],"area_id":"c1100000-0000-0000-0000-0000000000a1"}');
  insert into ids values ('p1', c);
  select * into r from public.admin_creator_pipeline() where id = c;
  assert r.instagram_handle = 'prospect.one', 'handle normalised';
  assert r.instagram_followers = 125000 and r.biggest_range = '100K-500K', 'followers and range';
  assert r.followers_checked_on = current_date, 'checked date set on its own';
  assert r.status = 'spotted' and r.area = 'CP Area', 'status and area';

  -- the same handle written another way is refused
  begin perform public.admin_save_creator(null, '{"instagram_handle":"@PROSPECT.ONE"}'); raise exception 'FAIL: duplicate handle';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; assert sqlerrm like '%already in the list%', sqlerrm; end;
  -- a compound is not an area; a bad status is refused; an empty row is refused
  begin perform public.admin_save_creator(c, '{"area_id":"c1100000-0000-0000-0000-0000000000a2"}'); raise exception 'FAIL: compound as area';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.admin_save_creator(c, '{"status":"famous"}'); raise exception 'FAIL: bad status';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.admin_save_creator(null, '{"notes":"only a note"}'); raise exception 'FAIL: row with no name or handle';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- editing the number later keeps the old one in the change history
  perform public.admin_save_creator(c, '{"instagram_followers":"600000"}');
  assert (select biggest_range from public.admin_creator_pipeline() where id = c) = '500K-1M', 'range follows the number';

  perform public.admin_add_creator_contact(c, 'instagram_dm');
  assert (select status from public.admin_creator_pipeline() where id = c) = 'contacted', 'first reach-out moves to contacted';
  perform public.admin_add_creator_contact(c, 'whatsapp', 'they_replied', null, 'Interested');
  assert (select status from public.admin_creator_pipeline() where id = c) = 'replied', 'reply moves to replied';
  begin perform public.admin_add_creator_contact(c, 'pigeon'); raise exception 'FAIL: bad channel';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform public.admin_add_creator_brand(c, 'cp juhayna', 'ambassador', 2025);
  perform public.admin_add_creator_brand(c, 'Some Unknown Brand', 'paid_post');
  assert (select count(*) from jsonb_array_elements(public.admin_creator_detail(c) -> 'brands') e where e ->> 'brand_id' = 'cp_brand_juh') = 1, 'typed name matched the brand list';
  assert (select brand_work from public.admin_creator_pipeline() where id = c) like '%CP Juhayna (ambassador, 2025)%', 'brand summary';
end $$;

-- nothing is deleted, even by the table owner
reset role;
do $$
begin
  begin delete from public.creator_pipeline; raise exception 'FAIL: deleted a creator';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert (select count(*) from public.audit_log where table_name = 'creator_pipeline' and old_data ->> 'instagram_followers' = '125000' and new_data ->> 'instagram_followers' = '600000') = 1, 'old follower number kept in history';
end $$;

-- a member who signs up with the same handle joins the reached-out row; a new creator is added on their own
update public.profiles set username = 'cp_creator', display_name = 'Prospect One', instagram_url = 'https://instagram.com/prospect.one/'
 where id = 'c1100000-0000-0000-0000-000000000003';
update public.profiles set is_creator = true, tiktok_url = 'https://www.tiktok.com/@cp.member' where id = 'c1100000-0000-0000-0000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub', 'c1100000-0000-0000-0000-000000000001', false);
do $$
declare r record;
begin
  select * into r from public.admin_creator_pipeline() where id = (select id from ids where k = 'p1');
  assert r.member_id = 'c1100000-0000-0000-0000-000000000003' and r.status = 'signed_up', 'reached-out row joined its member';
  assert r.username = 'cp_creator', 'member shown';
  select * into r from public.admin_creator_pipeline() where member_id = 'c1100000-0000-0000-0000-000000000002';
  assert r.status = 'signed_up' and r.tiktok_handle = 'cp.member', 'creator added on their own';

  -- brand-safe export: only creators who said yes, no contact details
  perform public.admin_save_creator((select id from ids where k = 'p1'), '{"share_with_brands":"yes","contact_phone":"+20 100 123 4567"}');
  assert (select share_answer_on from public.admin_creator_pipeline() where id = (select id from ids where k = 'p1')) = current_date, 'consent date';
  assert (select count(*) from public.admin_export_creator_pipeline(true) where username like 'cp\_%') = 1, 'brand-safe export has only yes';
  assert (select contact_phone from public.admin_export_creator_pipeline(true) where username like 'cp\_%') is null, 'no phone in brand-safe export';
  assert (select contact_phone from public.admin_export_creator_pipeline(false) where username = 'cp_creator') = '+201001234567', 'phone cleaned';

  perform public.admin_set_creator_archived((select id from ids where k = 'p1'), true);
  assert not exists (select 1 from public.admin_creator_pipeline() where id = (select id from ids where k = 'p1')), 'archived hidden';
  assert exists (select 1 from public.admin_creator_pipeline(true) where id = (select id from ids where k = 'p1')), 'archived kept';
end $$;
reset role;
select 'creator pipeline ok';
do $$
begin
  assert public.creator_handle('https://www.facebook.com/share/14V8cQ3AGG5/') is null, 'facebook share link is not a handle';
  assert public.creator_handle('https://www.facebook.com/eman.emmy.kitchen?mibextid=x') = 'eman.emmy.kitchen', 'facebook page handle';
  assert public.creator_handle('https://www.facebook.com/groups/12345') is null, 'group link is not a handle';
end $$;
select 'creator handles ok';
