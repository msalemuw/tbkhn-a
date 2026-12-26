-- Behaviour checks for 0113_deleted_accounts.sql. Every check raises on failure. Runs in one transaction and leaves nothing behind.
\set ON_ERROR_STOP on
begin;
create function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, true); $$;
create function pg_temp.id(n int) returns uuid language sql as $$ select ('de000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email) values (pg_temp.id(1), 'gone.member+x@gmail.com'), (pg_temp.id(2), 'da-owner@example.com'), (pg_temp.id(3), 'da-spam@example.com'), (pg_temp.id(4), 'da-mod@example.com'), (pg_temp.id(5), 'da-friend@example.com');
update public.profiles set username = 'da_gone', display_name = 'Gone Person', governorate = 'Giza', area = 'Sheikh Zayed', gender = 'female', birth_year = extract(year from now())::int - 30,
  whatsapp = '+201012345678', heard_from = 'friend', created_at = now() - interval '40 days' where id = pg_temp.id(1);
update public.profiles set username = 'da_owner' where id = pg_temp.id(2);
update public.profiles set username = 'da_spam', display_name = 'Spam' where id = pg_temp.id(3);
update public.profiles set username = 'da_mod' where id = pg_temp.id(4);
update public.profiles set username = 'da_friend' where id = pg_temp.id(5);
insert into public.admin_staff (user_id, role) values (pg_temp.id(2), 'owner'), (pg_temp.id(4), 'moderator');
insert into public.posts (id, author_id, kind, caption, dish_name, media_path) values (pg_temp.id(11), pg_temp.id(1), 'signature', 'Secret family caption', 'Koshary', 'x/y.jpg');
insert into public.likes (post_id, user_id) values (pg_temp.id(11), pg_temp.id(5));
insert into public.messages (id, sender_id, recipient_id, body) values (pg_temp.id(12), pg_temp.id(1), pg_temp.id(5), 'my private words');
insert into public.member_notes (member_id, author_id, body) values (pg_temp.id(1), pg_temp.id(4), 'Called her twice');
insert into public.member_warnings (member_id, issued_by, message) values (pg_temp.id(1), pg_temp.id(4), 'Please be kind');
insert into public.app_events (user_id, session_id, event, value, platform, app_version) values (pg_temp.id(1), 's', 'delete_reason', 'few_posts', 'ios', '1.0.3');
insert into public.reports (id, reporter_id, profile_id, reason) values (pg_temp.id(14), pg_temp.id(5), pg_temp.id(4), 'About someone else');
update public.reports set handled_by = pg_temp.id(1) where id = pg_temp.id(14);
insert into public.support_tickets (id, user_id, subject) values (pg_temp.id(13), pg_temp.id(1), 'Help me');
insert into public.support_messages (ticket_id, sender, body) values (pg_temp.id(13), 'member', 'My street is X');
insert into storage.objects (bucket_id, name) values ('media', pg_temp.id(3) || '/a.jpg'), ('media', pg_temp.id(5) || '/keep.jpg');

-- a member deletes their own account, even with a support conversation open
set local role authenticated;
select pg_temp.act_as(pg_temp.id(1)::text);
select public.delete_my_account();
reset role;
do $$ declare d public.deleted_accounts; begin
  select * into d from public.deleted_accounts where member_id = pg_temp.id(1);
  assert d.deleted_by = 'member' and d.reason_code = 'few_posts', 'who and why: ' || coalesce(d.deleted_by, '?') || coalesce(d.reason_code, '?');
  assert d.area = 'Sheikh Zayed' and d.gender = 'female' and d.age_group = '25 to 34' and d.platform = 'ios' and d.days_stayed = 40, 'the group';
  assert d.posts = 1 and d.likes_received = 1 and d.warnings = 1, 'what they did';
  assert d.person ->> 'email' = 'gone.member+x@gmail.com' and d.person -> 'notes' -> 0 ->> 'by' = 'da_mod', 'who they were';
  assert cardinality(d.codes) = 2 and d.codes::text not like '%gone%', 'codes';
  assert exists (select 1 from public.support_tickets where id = pg_temp.id(13) and user_id is null), 'the conversation stays';
end $$;

-- staff delete with a reason from the list; the photos can then be cleared by the owner only
set local role authenticated;
select pg_temp.act_as(pg_temp.id(2)::text);
select public.admin_delete_member(pg_temp.id(3), 'Spam or fake: many adverts');
do $$ begin
  assert (select count(*) from public.admin_deleted_photos(array[pg_temp.id(3), pg_temp.id(5)])) = 1, 'only the deleted member''s photos';
  delete from storage.objects where name = pg_temp.id(5) || '/keep.jpg';
  assert not found, 'a living member''s photo cannot be removed';
  delete from storage.objects where name = pg_temp.id(3) || '/a.jpg';
  assert found, 'the owner clears the folder';
  assert (select x ->> 'reason_code' from jsonb_array_elements(public.admin_deleted_accounts()) x where x ->> 'member_id' = pg_temp.id(3)::text) = 'spam_or_fake', 'staff reason';
  assert not (public.admin_deleted_accounts() -> 0 ? 'codes'), 'codes never leave';
  assert jsonb_array_length(public.admin_deleted_account(pg_temp.id(1)) -> 'timeline') >= 3, 'timeline';
end $$;
-- moderators read, only the owner erases; members get nothing
select pg_temp.act_as(pg_temp.id(4)::text);
do $$ begin
  perform public.admin_deleted_reasons('area');
  begin perform public.admin_erase_deleted(pg_temp.id(1)); raise exception 'FAIL: moderator erased'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
end $$;
select pg_temp.act_as(pg_temp.id(5)::text);
do $$ begin
  begin perform public.admin_deleted_accounts(); raise exception 'FAIL: member read'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  begin perform 1 from public.deleted_accounts; raise exception 'FAIL: table open'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.return_key; raise exception 'FAIL: key open'; exception when insufficient_privilege then null; end;
  begin perform public.return_code('email', 'a'); raise exception 'FAIL: code open'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- the same person comes back: same Gmail written another way, then someone else by phone only
insert into auth.users (id, email) values (pg_temp.id(6), 'GoneMember@gmail.com');
insert into auth.users (id, email) values (pg_temp.id(7), 'nobody@example.com');
do $$ begin
  assert (select returned_id = pg_temp.id(6) and returned_by = 'email' from public.deleted_accounts where member_id = pg_temp.id(1)), 'recognised';
  assert (select returned_at is null from public.deleted_accounts where member_id = pg_temp.id(3)), 'nobody else';
end $$;
set local role authenticated;
select pg_temp.act_as(pg_temp.id(2)::text);
do $$ begin
  assert (select gone = 1 and came_back = 1 from public.admin_deleted_reasons('area') where label = 'Sheikh Zayed' and reason_code = 'few_posts'), 'by area';
  assert not exists (select 1 from public.admin_deleted_reasons('all') where reason_code = 'spam_or_fake'), 'staff deletions apart';
end $$;
reset role;

-- nothing is erased early; after 90 days what identifies them goes, what we learn from stays
select public.erase_old_deleted_accounts();
do $$ begin assert (select person is not null from public.deleted_accounts where member_id = pg_temp.id(1)), 'not early'; end $$;
update public.deleted_accounts set deleted_at = now() - interval '91 days' where member_id in (pg_temp.id(1), pg_temp.id(3));
select public.erase_old_deleted_accounts();
do $$ declare v text; begin
  assert (select person is null and erased_at is not null and area = 'Sheikh Zayed' and reason_code = 'few_posts' and returned_id is not null and cardinality(codes) = 2 from public.deleted_accounts where member_id = pg_temp.id(1)), 'kept the learning';
  select string_agg(coalesce(old_data::text, '') || coalesce(new_data::text, ''), ' ') into v from public.audit_log where id in (select public.member_audit_ids(pg_temp.id(1)));
  assert v !~ 'Gone Person|da_gone|201012345678|Secret family|my private words|1995', 'history erased: ' || coalesce(substring(v from 'Gone Person|da_gone|201012345678|Secret family|my private words'), '');
  assert v ~ 'Koshary', 'the dish stays';
  assert exists (select 1 from public.audit_log where table_name = 'reports' and new_data ->> 'reason' = 'About someone else'), 'other people''s records stay';
  assert not exists (select 1 from public.admin_actions where target_id = pg_temp.id(3)::text and (reason is not null or details::text ~ 'da_spam|example.com')), 'action log erased';
  assert not exists (select 1 from public.support_messages where ticket_id = pg_temp.id(13) and body <> '[erased]'), 'support erased';
end $$;
update public.deleted_accounts set deleted_at = now() - interval '25 months' where member_id = pg_temp.id(1);
select public.erase_old_deleted_accounts();
do $$ begin assert (select codes = '{}' from public.deleted_accounts where member_id = pg_temp.id(1)), 'codes removed after 24 months'; end $$;
rollback;
select 'deleted_accounts_test ok';
