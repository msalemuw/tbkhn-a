-- Behaviour checks for 0112_creator_from_members.sql. Every check raises on failure.
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id, email) values
  ('c1120000-0000-0000-0000-000000000001', 'cm-owner@example.com'),
  ('c1120000-0000-0000-0000-000000000002', 'cm-plain@example.com'),
  ('c1120000-0000-0000-0000-000000000003', 'cm-blogger@example.com'),
  ('c1120000-0000-0000-0000-000000000004', 'cm-support@example.com');
insert into public.profiles (id) select id from auth.users where id::text like 'c1120000-%' on conflict do nothing;
update public.profiles set username = 'cm_' || split_part(split_part(u.email, '@', 1), '-', 2), display_name = initcap(split_part(split_part(u.email, '@', 1), '-', 2))
  from auth.users u where u.id = profiles.id and u.id::text like 'c1120000-%';
update public.profiles set instagram_url = 'https://instagram.com/cm_blogger' where id = 'c1120000-0000-0000-0000-000000000003';
insert into public.admin_staff (user_id, role) values
  ('c1120000-0000-0000-0000-000000000001', 'owner'),
  ('c1120000-0000-0000-0000-000000000004', 'support');
-- a reached-out blogger with the same Instagram handle is joined, not duplicated
insert into public.creator_pipeline (display_name, instagram_handle, status) values ('Reached blogger', 'cm_blogger', 'contacted');

set role authenticated;
select set_config('request.jwt.claim.sub', 'c1120000-0000-0000-0000-000000000004', false);
do $$
begin
  begin perform * from public.admin_creator_candidates(''); raise exception 'FAIL: support listed members';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.admin_add_member_as_creator('c1120000-0000-0000-0000-000000000002'); raise exception 'FAIL: support added';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;

select set_config('request.jwt.claim.sub', 'c1120000-0000-0000-0000-000000000001', false);
do $$
declare id1 uuid; id2 uuid; n int; r record; has_archived boolean;
begin
  -- search finds members; an empty search still lists some
  select count(*) into n from public.admin_creator_candidates('cm_plain');
  if n <> 1 then raise exception 'FAIL: search found %', n; end if;
  select count(*) into n from public.admin_creator_candidates('');
  if n < 3 then raise exception 'FAIL: empty search found %', n; end if;
  -- adding a plain member creates a signed-up row
  id1 := public.admin_add_member_as_creator('c1120000-0000-0000-0000-000000000002');
  select * into r from public.admin_creator_pipeline(false) x where x.id = id1;
  if r.member_id is distinct from 'c1120000-0000-0000-0000-000000000002'::uuid or r.status <> 'signed_up' then raise exception 'FAIL: plain member row'; end if;
  -- adding again returns the same row
  if public.admin_add_member_as_creator('c1120000-0000-0000-0000-000000000002') <> id1 then raise exception 'FAIL: added twice'; end if;
  -- the blogger joins the reached-out row and keeps one row only
  id2 := public.admin_add_member_as_creator('c1120000-0000-0000-0000-000000000003');
  select count(*) into n from public.admin_creator_pipeline(false) x where x.instagram_handle = 'cm_blogger';
  if n <> 1 then raise exception 'FAIL: duplicate handle rows %', n; end if;
  select * into r from public.admin_creator_pipeline(false) x where x.id = id2;
  if r.member_id is distinct from 'c1120000-0000-0000-0000-000000000003'::uuid or r.name <> 'Reached blogger' then raise exception 'FAIL: blogger not joined'; end if;
  -- archived rows come back
  perform public.admin_set_creator_archived(id1, true, null);
  perform public.admin_add_member_as_creator('c1120000-0000-0000-0000-000000000002');
  if not exists (select 1 from public.admin_creator_pipeline(false) x where x.id = id1) then raise exception 'FAIL: not restored'; end if;
  -- the list marks members already in it
  if not (select in_list from public.admin_creator_candidates('cm_plain') limit 1) then raise exception 'FAIL: in_list'; end if;
  -- unknown member
  begin perform public.admin_add_member_as_creator(gen_random_uuid()); raise exception 'FAIL: unknown member';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;
select 'creator_from_members ok';
