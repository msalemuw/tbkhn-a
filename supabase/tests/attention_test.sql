-- Behaviour checks for 0092_attention_tracking.sql (run on a database with all migrations applied). Every check raises on failure.
\set ON_ERROR_STOP on
create function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false); $$;
reset role;
insert into auth.users (id, email) values ('e0000000-0000-0000-0000-000000000001', 'owner@x.com');
insert into public.admin_staff (user_id, role) values ('e0000000-0000-0000-0000-000000000001', 'owner');
-- 7 members in the same area, so a group of 5 or more exists
insert into auth.users (id, email) select ('e0000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'm' || g || '@x.com' from generate_series(1, 7) g;
update public.profiles set area = 'Maadi', governorate = 'Cairo' where id::text like 'e0000000-0000-0000-0000-0000000001%';
insert into public.competitions (id, name, starts_at, ends_at, all_communities, score_mode) values ('e1000000-0000-0000-0000-000000000001', 'Test', now() - interval '1 day', now() + interval '5 days', true, 'total');
insert into public.competition_banners (id, competition_id, kind, title, body) values ('e2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'sponsor', 'Sponsor', 'A sponsor line');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare v_c uuid; n int;
begin
  v_c := public.admin_save_campaign(null, 'Pepsi launch', 'Pepsi', 'active');
  perform public.admin_set_banner_campaign('e2000000-0000-0000-0000-000000000001', v_c);
  begin perform public.admin_save_campaign(null, 'x', 'Pepsi', 'active'); raise exception 'short name allowed'; exception when others then if sqlerrm = 'short name allowed' then raise; end if; end;
  begin perform public.admin_save_campaign(null, 'Valid name', 'Pepsi', 'running'); raise exception 'bad status allowed'; exception when others then if sqlerrm = 'bad status allowed' then raise; end if; end;
end $$;
-- seven members each see the banner twice (with dwell), five click once; one member sends a duplicate event id
do $$
declare i int; u text;
begin
  for i in 1..7 loop
    u := 'e0000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0');
    perform set_config('request.jwt.claim.sub', u, false);
    perform public.log_events(jsonb_build_array(
      jsonb_build_object('event', 'impression', 'session', 's' || i, 'type', 'competition_banner', 'id', 'e2000000-0000-0000-0000-000000000001', 'ms', 2000, 'surface', 'banner', 'pos', 0, 'slide', 1, 'n', 1, 'eid', 's' || i || '-1', 'campaign', gen_random_uuid()),
      jsonb_build_object('event', 'impression', 'session', 's' || i, 'type', 'competition_banner', 'id', 'e2000000-0000-0000-0000-000000000001', 'ms', 4000, 'surface', 'banner', 'pos', 0, 'n', 2, 'eid', 's' || i || '-2')));
    if i <= 5 then
      perform public.log_events(jsonb_build_array(jsonb_build_object('event', 'click', 'session', 's' || i, 'type', 'competition_banner', 'id', 'e2000000-0000-0000-0000-000000000001', 'eid', 's' || i || '-3')));
    end if;
  end loop;
  -- the same batch sent again (a lost reply) must not count twice
  perform set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-000000000101', false);
  perform public.log_events(jsonb_build_array(jsonb_build_object('event', 'impression', 'session', 's1', 'type', 'competition_banner', 'id', 'e2000000-0000-0000-0000-000000000001', 'ms', 2000, 'surface', 'banner', 'eid', 's1-1')));
end $$;
reset role;
do $$
declare v_c uuid;
begin
  select id into v_c from public.campaigns limit 1;
  if not exists (select 1 from public.admin_actions where action = 'campaign_created') then raise exception 'campaign not logged'; end if;
  if (select count(*) from public.app_events where event = 'impression') <> 14 then raise exception 'duplicate counted or events lost: %', (select count(*) from public.app_events where event = 'impression'); end if;
  if (select count(*) from public.app_events where campaign_id = v_c) <> 19 then raise exception 'campaign not set from the banner'; end if;
  if exists (select 1 from public.app_events where event = 'impression' and surface is distinct from 'banner') then raise exception 'surface lost'; end if;
  -- an unknown surface is dropped, not stored
  perform set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-000000000101', false);
end $$;
set role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000101');
select public.log_events('[{"event":"impression","session":"z","type":"post","id":"abc","surface":"nonsense","pos":99999999,"eid":"z1"}]'::jsonb);
reset role;
do $$ begin
  if (select surface from public.app_events where event_uid = 'z1') is not null then raise exception 'unknown surface kept'; end if;
  if (select position from public.app_events where event_uid = 'z1') is not null then raise exception 'huge position kept'; end if;
end $$;
-- report: owner sees groups of 5 or more only; a non-owner is refused; members cannot read events
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare r record; v_c uuid;
begin
  select id into v_c from public.admin_campaigns() limit 1;
  select * into r from public.campaign_report(v_c, 30) where area is null;
  if r.impressions <> 14 or r.reach <> 7 or r.clicks <> 5 or r.avg_dwell_ms <> 3000 or r.repeat_viewers <> 7 then raise exception 'report numbers wrong: %', r; end if;
  if not exists (select 1 from public.campaign_report(v_c, 30) where area = 'Maadi') then raise exception 'area row missing'; end if;
end $$;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000102');
do $$ begin
  begin perform * from public.campaign_report(gen_random_uuid(), 30); raise exception 'non-owner saw report'; exception when others then if sqlerrm = 'non-owner saw report' then raise; end if; end;
  begin perform * from public.app_events; raise exception 'events readable'; exception when insufficient_privilege then null; end;
  begin perform * from public.campaigns; raise exception 'campaigns readable'; exception when insufficient_privilege then null; end;
end $$;
-- a group below 5 is hidden: take the clicks and impressions of only 4 members
reset role;
delete from public.app_events where user_id::text not like 'e0000000-0000-0000-0000-00000000010%' or user_id::text in ('e0000000-0000-0000-0000-000000000105','e0000000-0000-0000-0000-000000000106','e0000000-0000-0000-0000-000000000107');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
set role authenticated;
do $$ begin
  if exists (select 1 from public.campaign_report((select c.id from public.admin_campaigns() c limit 1), 30)) then raise exception 'a group under 5 was shown'; end if;
end $$;
reset role;
select 'attention tests ok' as result;
