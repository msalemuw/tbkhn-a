-- Behaviour checks for 0111_creator_self_details.sql. Every check raises on failure.
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id, email) values
  ('c1110000-0000-0000-0000-000000000001', 'csd-creator@example.com'),
  ('c1110000-0000-0000-0000-000000000002', 'csd-plain@example.com'),
  ('c1110000-0000-0000-0000-000000000003', 'csd-owner@example.com'),
  ('c1110000-0000-0000-0000-000000000004', 'csd-other@example.com');
insert into public.profiles (id) select id from auth.users where id::text like 'c1110000-%' on conflict do nothing;
update public.profiles set username = 'csd_' || right(id::text, 1), display_name = 'Csd ' || right(id::text, 1) where id::text like 'c1110000-%';
update public.profiles set is_creator = true where id in ('c1110000-0000-0000-0000-000000000001', 'c1110000-0000-0000-0000-000000000004');
insert into public.admin_staff (user_id, role) values ('c1110000-0000-0000-0000-000000000003', 'owner');
insert into public.food_brands (brand_id, name_en) values ('csd_brand', 'CSD Brand') on conflict do nothing;

set role authenticated;
-- a member who did not say they are a creator has nothing to fill in
select set_config('request.jwt.claim.sub', 'c1110000-0000-0000-0000-000000000002', false);
do $$
begin
  assert public.my_creator_details() is null, 'no row for a plain member';
  begin perform public.save_my_creator_details('{"niches":["chef"]}'); raise exception 'FAIL: plain member saved';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;

-- a creator picks ranges, niche, consent and brands
select set_config('request.jwt.claim.sub', 'c1110000-0000-0000-0000-000000000001', false);
do $$
declare d jsonb; w uuid;
begin
  d := public.my_creator_details();
  assert d is not null and d ->> 'share_with_brands' = 'unknown', 'row exists from sign-up';
  perform public.save_my_creator_details('{"ranges":{"instagram":"100k_500k","tiktok":"10k_50k"},"niches":["chef","healthy"],"share_with_brands":"yes"}');
  d := public.my_creator_details();
  assert d -> 'ranges' ->> 'instagram' = '100k_500k' and d -> 'niches' ? 'chef' and d ->> 'share_with_brands' = 'yes', 'saved';
  begin perform public.save_my_creator_details('{"ranges":{"instagram":"millions"}}'); raise exception 'FAIL: bad range';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.save_my_creator_details('{"niches":["astronaut"]}'); raise exception 'FAIL: bad niche';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.save_my_creator_details('{"share_with_brands":"maybe"}'); raise exception 'FAIL: bad consent';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.add_my_creator_brand('csd brand', 'ambassador', 2025);
  w := public.add_my_creator_brand('Unknown Co', 'gifted');
  assert jsonb_array_length(public.my_creator_details() -> 'brands') = 2, 'two brands';
  perform public.remove_my_creator_brand(w);
  assert jsonb_array_length(public.my_creator_details() -> 'brands') = 1, 'one brand left';
  begin perform public.add_my_creator_brand('X', 'dancer'); raise exception 'FAIL: bad kind';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
end $$;

-- another creator cannot touch this creator's brand entries
select set_config('request.jwt.claim.sub', 'c1110000-0000-0000-0000-000000000004', false);
do $$
declare mine uuid;
begin
  perform public.my_creator_details();
  begin perform public.remove_my_creator_brand((select w.id from public.creator_brand_work w
      join public.creator_pipeline c on c.id = w.creator_id where c.member_id = 'c1110000-0000-0000-0000-000000000001' and w.archived_at is null limit 1));
    raise exception 'FAIL: removed someone else''s brand';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
exception when insufficient_privilege then null;
end $$;

-- staff see the declared range and the brands; the brand-safe export includes this creator
select set_config('request.jwt.claim.sub', 'c1110000-0000-0000-0000-000000000003', false);
do $$
declare r record;
begin
  select * into r from public.admin_creator_pipeline() where username = 'csd_1';
  assert r.biggest_range = '100K-500K', 'declared range shown';
  assert r.brand_work like '%CSD Brand (ambassador, 2025)%', 'brand work shown';
  assert exists (select 1 from public.admin_export_creator_pipeline(true) where username = 'csd_1'), 'in brand-safe export';
  -- an exact number added by staff wins over the declared range
  perform public.admin_save_creator(r.id, '{"instagram_followers":"700000"}');
  assert (select biggest_range from public.admin_creator_pipeline() where username = 'csd_1') = '500K-1M', 'exact number wins';
end $$;
reset role;
select 'creator self details ok';
