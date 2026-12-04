-- Behaviour checks for 0091_about_you.sql (run on a database with all migrations applied). Every check raises on failure.
\set ON_ERROR_STOP on
reset role;
insert into auth.users (id, email) values ('d0000000-0000-0000-0000-000000000001', 'about@x.com');
do $$
declare r record;
begin
  -- fixed answers are accepted
  update public.profiles set gender = 'female', birth_year = 1990, household_size = 4, diet = '{vegan,low_carb,vegan}' where id = 'd0000000-0000-0000-0000-000000000001';
  select * into r from public.profiles where id = 'd0000000-0000-0000-0000-000000000001';
  if r.diet <> '{low_carb,vegan}' then raise exception 'diet should be sorted and without repeats, got %', r.diet; end if;
  -- bad answers are refused
  begin update public.profiles set gender = 'other' where id = r.id; raise exception 'bad gender allowed'; exception when check_violation then null; end;
  begin update public.profiles set household_size = 0 where id = r.id; raise exception 'household 0 allowed'; exception when check_violation then null; end;
  begin update public.profiles set household_size = 9 where id = r.id; raise exception 'household 9 allowed'; exception when check_violation then null; end;
  begin update public.profiles set birth_year = 1850 where id = r.id; raise exception 'birth year 1850 allowed'; exception when others then if sqlerrm = 'birth year 1850 allowed' then raise; end if; end;
  begin update public.profiles set birth_year = extract(year from now())::int + 1 where id = r.id; raise exception 'future birth year allowed'; exception when others then if sqlerrm = 'future birth year allowed' then raise; end if; end;
  begin update public.profiles set diet = '{pizza}' where id = r.id; raise exception 'unknown diet allowed'; exception when others then if sqlerrm = 'unknown diet allowed' then raise; end if; end;
  begin update public.profiles set diet = '{none,vegan}' where id = r.id; raise exception 'none plus vegan allowed'; exception when others then if sqlerrm = 'none plus vegan allowed' then raise; end if; end;
  -- an empty list is the same as not answering
  update public.profiles set diet = '{}' where id = r.id;
  if (select diet from public.profiles where id = r.id) is not null then raise exception 'empty diet should be null'; end if;
  -- every change keeps the old answers
  update public.profiles set household_size = 5 where id = r.id;
  if (select count(*) from public.profile_about_history where user_id = r.id) < 2 then raise exception 'history not kept'; end if;
  if not exists (select 1 from public.profile_about_history where user_id = r.id and gender = 'female' and birth_year = 1990 and diet = '{low_carb,vegan}') then raise exception 'old answers missing in history'; end if;
end $$;
-- private: another member cannot read the new columns, and cannot read the history table
select set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000009', false);
set role authenticated;
do $$ begin
  begin perform gender from public.profiles; raise exception 'gender readable'; exception when insufficient_privilege then null; end;
  begin perform birth_year from public.profiles; raise exception 'birth year readable'; exception when insufficient_privilege then null; end;
  begin perform * from public.profile_about_history; raise exception 'history readable'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'about you tests ok' as result;
