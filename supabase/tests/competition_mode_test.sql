-- Behaviour checks for 0079_competition_mode.sql (run on a database with all migrations applied). Every check raises on failure.
\set ON_ERROR_STOP on
create function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false); $$;
reset role;
insert into auth.users (id, email) values
 ('c0000000-0000-0000-0000-000000000001','o@x.com'),('c0000000-0000-0000-0000-000000000002','a@x.com'),('c0000000-0000-0000-0000-000000000003','b@x.com'),
 ('c0000000-0000-0000-0000-000000000004','l1@x.com'),('c0000000-0000-0000-0000-000000000005','l2@x.com'),('c0000000-0000-0000-0000-000000000006','l3@x.com');
insert into public.admin_staff (user_id, role) values ('c0000000-0000-0000-0000-000000000001','owner');
insert into public.communities (id, name, kind, governorate, status) values
 ('c1000000-0000-0000-0000-000000000001','Alpha Club','club','Giza','approved'),('c1000000-0000-0000-0000-000000000002','Beta Club','club','Giza','approved');
-- A belongs to Alpha, B to Beta. Posts carry no community of their own (like every real post), so scoring must follow membership.
insert into public.community_members (community_id, user_id) values
 ('c1000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002'),('c1000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003');
-- posts: A in window, A before window, B in window
insert into public.posts (id, author_id, kind, caption, media_path, community_id, created_at) values
 ('c2000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002','signature','a1','a.jpg',null, now() - interval '2 days'),
 ('c2000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000002','signature','a0','a.jpg',null, now() - interval '20 days'),
 ('c2000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000003','signature','b1','a.jpg',null, now() - interval '1 day');
-- likes: 3 on a1 (one before window), 1 on a0 (post before window), 2 on b1, 1 self like on b1
insert into public.likes (post_id, user_id, created_at) values
 ('c2000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000004', now() - interval '1 day'),
 ('c2000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000005', now() - interval '12 hours'),
 ('c2000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000006', now() - interval '10 days'),
 ('c2000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000004', now() - interval '1 day'),
 ('c2000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000004', now() - interval '1 day'),
 ('c2000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000005', now() - interval '2 hours'),
 ('c2000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000003', now() - interval '2 hours');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001');
set role authenticated;
select set_config('t.cid', public.admin_save_competition(null, 'Ramadan Cup', now() - interval '5 days', now() + interval '20 days', true, '{}', 'total', null)::text, false);
do $$ declare s record; begin
  select * into s from public.competition_standings(current_setting('t.cid')::uuid) where community_name='Alpha Club';
  if s.likes <> 2 or s.posts <> 1 or s.rank <> 1 and s.rank <> 2 then raise exception 'alpha wrong: %', s; end if;
  select * into s from public.competition_standings(current_setting('t.cid')::uuid) where community_name='Beta Club';
  if s.likes <> 2 or s.posts <> 1 then raise exception 'beta wrong (self like must not count): %', s; end if;
  if (select count(*) from public.competition_standings(current_setting('t.cid')::uuid)) <> 2 then raise exception 'row count'; end if;
  if (public.current_competition()->>'state') <> 'running' then raise exception 'state %', public.current_competition(); end if;
  if (public.current_competition()->>'likes')::int <> 4 then raise exception 'total likes %', public.current_competition(); end if;
end $$;
-- overlap is refused
do $$ begin
  begin perform public.admin_save_competition(null, 'Second', now(), now() + interval '3 days', true, '{}', 'total', null); raise exception 'overlap allowed'; exception when others then if sqlerrm = 'overlap allowed' then raise; end if; end;
end $$;
-- started competition needs a reason
do $$ begin
  begin perform public.admin_save_competition(current_setting('t.cid')::uuid, 'Ramadan Cup 2', now() - interval '5 days', now() + interval '21 days', true, '{}', 'total', null); raise exception 'no reason allowed'; exception when others then if sqlerrm = 'no reason allowed' then raise; end if; end;
  perform public.admin_save_competition(current_setting('t.cid')::uuid, 'Ramadan Cup 2', now() - interval '5 days', now() + interval '21 days', true, '{}', 'best_post', 'moved the end by a day');
  if (select score from public.competition_standings(current_setting('t.cid')::uuid) where community_name='Alpha Club') <> 2 then raise exception 'best_post wrong'; end if;
end $$;
-- a member cannot read the tables or call admin functions
select pg_temp.act_as('c0000000-0000-0000-0000-000000000002');
do $$ begin
  begin perform * from public.competitions; raise exception 'member read table'; exception when insufficient_privilege then null; end;
  begin perform public.admin_competitions(); raise exception 'member listed'; exception when others then if sqlerrm = 'member listed' then raise; end if; end;
end $$;
-- three-way menu switch
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001');
select public.admin_set_control('menu_mode', '"competition"'::jsonb);
do $$ begin
  if (public.app_status()->>'menu_mode') <> 'competition' or (public.app_status()->>'menu_enabled') <> 'false' then raise exception 'mode not applied: %', public.app_status(); end if;
end $$;
select public.admin_set_control('menu_mode', '"on"'::jsonb);
do $$ begin if (public.app_status()->>'menu_enabled') <> 'true' then raise exception 'on not applied'; end if;
  begin perform public.admin_set_control('menu_mode', '"banana"'::jsonb); raise exception 'bad mode allowed'; exception when others then if sqlerrm = 'bad mode allowed' then raise; end if; end; end $$;
select 'competition tests ok' as result;

-- 0080: members, per-community tops and the banner.
select pg_temp.act_as('c0000000-0000-0000-0000-000000000002');
do $$
declare r record; n int; cid uuid := current_setting('t.cid')::uuid;
begin
  select count(*) into n from public.competition_top_members(cid);
  if n <> 2 then raise exception 'top members count %', n; end if;
  if exists (select 1 from public.competition_top_members(cid) where rank <> 1 or score <> 2) then raise exception 'top members scores'; end if;
  if not exists (select 1 from public.competition_top_members(cid) where user_id = 'c0000000-0000-0000-0000-000000000002' and community_name = 'Alpha Club') then raise exception 'member community'; end if;
  -- the author's own like and the early like never count
  select * into r from public.competition_community_tops(cid, 'alp');
  if r.community_name <> 'Alpha Club' or jsonb_array_length(r.top) <> 1 or (r.top->0->>'user_id') <> 'c0000000-0000-0000-0000-000000000002' then raise exception 'alpha tops %', r; end if;
  select count(*) into n from public.competition_community_tops(cid, null);
  if n <> 2 then raise exception 'community list count %', n; end if;
  if (select count(*) from public.competition_community_tops(cid, '%')) <> 0 then raise exception 'wildcard must not match everything'; end if;
  begin perform public.competition_member_scores(cid); raise exception 'raw scores exposed'; exception when insufficient_privilege then null; end;
end $$;
select 'competition members tests ok' as result;

-- 0081: several banners per competition.
select pg_temp.act_as('c0000000-0000-0000-0000-000000000001');
do $$
declare cid uuid := current_setting('t.cid')::uuid; b1 uuid; b2 uuid; b3 uuid; n int;
begin
  b1 := public.admin_save_banner(null, cid, 'sponsor', 'Acme', 'Fresh and local', 'https://acme.example/x', 'c0000000-0000-0000-0000-000000000001/1700000000.png', 2, true);
  b2 := public.admin_save_banner(null, cid, 'announcement', 'Final week', 'Last chance to post your signature dish', null, null, 1, true);
  if jsonb_array_length(public.current_competition()->'banners') <> 2 then raise exception 'two banners expected %', public.current_competition(); end if;
  if (public.current_competition()->'banners'->0->>'title') <> 'Final week' then raise exception 'order by position'; end if;
  begin perform public.admin_save_banner(null, cid, 'sponsor', 'Bad', 'Outside picture', null, 'https://evil.example/x.png', 0, true); raise exception 'outside picture allowed'; exception when others then if sqlerrm = 'outside picture allowed' then raise; end if; end;
  begin perform public.admin_save_banner(null, cid, 'sponsor', 'Bad', 'Plain http link', 'http://acme.example', null, 0, true); raise exception 'http link allowed'; exception when others then if sqlerrm = 'http link allowed' then raise; end if; end;
  begin perform public.admin_save_banner(null, cid, 'ad', 'Bad', 'Unknown kind here', null, null, 0, true); raise exception 'bad kind allowed'; exception when others then if sqlerrm = 'bad kind allowed' then raise; end if; end;
  -- hide one, then remove one (needs a reason)
  perform public.admin_save_banner(b2, cid, 'announcement', 'Final week', 'Last chance to post your signature dish', null, null, 1, false);
  if jsonb_array_length(public.current_competition()->'banners') <> 1 then raise exception 'inactive banner still shown'; end if;
  begin perform public.admin_remove_banner(b1, 'x'); raise exception 'removal without reason allowed'; exception when others then if sqlerrm = 'removal without reason allowed' then raise; end if; end;
  -- 0089: a picture-only banner is allowed; no picture and no text is not
  b3 := public.admin_save_banner(null, cid, 'sponsor', '', '', null, 'c0000000-0000-0000-0000-000000000001/1700000001.png', 3, true);
  begin perform public.admin_save_banner(null, cid, 'sponsor', '', '', null, null, 4, true); raise exception 'empty banner allowed'; exception when others then if sqlerrm = 'empty banner allowed' then raise; end if; end;
  begin perform public.admin_save_banner(null, cid, 'sponsor', 'X', '', null, null, 4, true); raise exception 'one letter title allowed'; exception when others then if sqlerrm = 'one letter title allowed' then raise; end if; end;
  perform public.admin_remove_banner(b3, 'test cleanup');
  perform public.admin_remove_banner(b1, 'sponsor withdrew');
  if jsonb_array_length(public.current_competition()->'banners') <> 0 then raise exception 'removed banner still shown'; end if;
  select count(*) into n from public.admin_banners(cid); if n <> 1 then raise exception 'admin list should hold the hidden one only, got %', n; end if;
  if (select banner_count from public.admin_competitions() where id = cid) <> 1 then raise exception 'banner_count'; end if;
end $$;
-- a member cannot read or change banners
select pg_temp.act_as('c0000000-0000-0000-0000-000000000002');
do $$
begin
  begin perform * from public.competition_banners; raise exception 'member read banners'; exception when insufficient_privilege then null; end;
  begin perform public.admin_save_banner(null, current_setting('t.cid')::uuid, 'sponsor', 'Sneaky', 'Not allowed to add', null, null, 0, true); raise exception 'member added banner'; exception when others then if sqlerrm = 'member added banner' then raise; end if; end;
end $$;
-- top members: a member in two communities is scored once, and shown with their main area
reset role;
insert into public.communities (id, name, kind, governorate, status) values ('c1000000-0000-0000-0000-000000000003','Gamma Area','area','Giza','approved');
insert into public.community_members (community_id, user_id) values ('c1000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000002');
insert into public.posts (id, author_id, kind, caption, media_path, community_id, created_at) values
 ('c2000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000002','signature','a2','a.jpg',null, now() - interval '1 day');
insert into public.likes (post_id, user_id, created_at) values ('c2000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000006', now() - interval '3 hours');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000004');
set role authenticated;
do $$ declare t record; begin
  select * into t from public.competition_top_members(current_setting('t.cid')::uuid, 3) where username is not distinct from (select username from public.profiles where id = 'c0000000-0000-0000-0000-000000000002');
  if t.score <> 2 then raise exception 'member score is the most-liked dish (2), not the total (3) and not once per community, got %', t; end if;
  if t.community_name <> 'Gamma Area' then raise exception 'main area must be shown, got %', t; end if;
end $$;
-- competition list: the running one is listed, a past one shows its winner, a cancelled one is not listed
reset role;
insert into public.competitions (id, name, starts_at, ends_at, all_communities, score_mode) values
 ('c3000000-0000-0000-0000-000000000001','Old Cup', now() - interval '60 days', now() - interval '40 days', true, 'total'),
 ('c3000000-0000-0000-0000-000000000002','Cancelled Cup', now() - interval '100 days', now() - interval '90 days', true, 'total');
update public.competitions set cancelled_at = now() where id = 'c3000000-0000-0000-0000-000000000002';
select pg_temp.act_as('c0000000-0000-0000-0000-000000000004');
set role authenticated;
do $$ begin
  if (select count(*) from public.competition_list() where name = 'Cancelled Cup') <> 0 then raise exception 'cancelled listed'; end if;
  if (select state from public.competition_list() where name = 'Old Cup') <> 'ended' then raise exception 'old state'; end if;
  if (select state from public.competition_list() where name = 'Ramadan Cup') <> 'running' then raise exception 'running state'; end if;
end $$;
select 'competition banners tests ok' as result;

-- Title holders and the winning post
reset role;
insert into public.posts (id, author_id, kind, caption, media_path, community_id, created_at) values
 ('c2000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000003','signature','b-past','a.jpg',null, now() - interval '25 days'),
 ('c2000000-0000-0000-0000-00000000000a','c0000000-0000-0000-0000-000000000003','signature','b-past2','a.jpg',null, now() - interval '24 days');
insert into public.likes (post_id, user_id, created_at) values
 ('c2000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000004', now() - interval '23 days'),
 ('c2000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000005', now() - interval '23 days'),
 ('c2000000-0000-0000-0000-00000000000a','c0000000-0000-0000-0000-000000000004', now() - interval '23 days');
insert into public.competitions (id, name, starts_at, ends_at, all_communities, score_mode) values
 ('c3000000-0000-0000-0000-000000000003','Past Cup', now() - interval '30 days', now() - interval '22 days', true, 'total');
select pg_temp.act_as('c0000000-0000-0000-0000-000000000004');
set role authenticated;
do $$ begin
  if (select count(*) from public.competition_title_holders()) <> 1 then raise exception 'one title holder expected, got %', (select count(*) from public.competition_title_holders()); end if;
  if (select competition_name from public.competition_title_holders()) <> 'Past Cup' then raise exception 'holder competition'; end if;
  if (select user_id from public.competition_title_holders()) <> 'c0000000-0000-0000-0000-000000000003' then raise exception 'holder user'; end if;
  if (select score from public.competition_title_holders()) <> 2 then raise exception 'holder score'; end if;
  if (select post_id from public.competition_title_holders()) <> 'c2000000-0000-0000-0000-000000000009' then raise exception 'winning post is the most liked one'; end if;
  if (select post_id from public.competition_top_members('c3000000-0000-0000-0000-000000000003', 3) limit 1) <> 'c2000000-0000-0000-0000-000000000009' then raise exception 'top member post'; end if;
  if (select post_id from public.competition_top_members(current_setting('t.cid')::uuid, 3) where user_id = 'c0000000-0000-0000-0000-000000000002') <> 'c2000000-0000-0000-0000-000000000001' then raise exception 'running top member post'; end if;
  if not exists (select 1 from public.competition_community_tops(current_setting('t.cid')::uuid, null, 20, 0) t, jsonb_array_elements(t.top) e where e->>'post_id' is not null) then raise exception 'community tops carry post ids'; end if;
end $$;
select pg_temp.act_as('c0000000-0000-0000-0000-000000000002');
do $$ begin
  if (select members from public.my_community_ranks() where community_name = 'Alpha Club') <> 1 then raise exception 'member count'; end if;
end $$;
do $$ begin
  -- all-time: B's best dish (post ...03) has 2 likes plus a self like; A's best (post ...01) has 3 likes
  if (select user_id from public.app_top_members(3) where rank = 1 limit 1) <> 'c0000000-0000-0000-0000-000000000002' then raise exception 'app top 1 should be A'; end if;
  if (select score from public.app_top_members(3) where user_id = 'c0000000-0000-0000-0000-000000000003') is null then raise exception 'B ranked'; end if;
  if (select post_id from public.app_top_members(3) where user_id = 'c0000000-0000-0000-0000-000000000002') <> 'c2000000-0000-0000-0000-000000000001' then raise exception 'app top post'; end if;
end $$;
do $$ begin
  if (select count(*) from public.competition_top_members(current_setting('t.cid')::uuid, 200)) < (select count(*) from public.competition_top_members(current_setting('t.cid')::uuid, 3)) then raise exception 'p_limit 200 must return at least as many as 3'; end if;
end $$;
select 'title holders tests ok' as result;
