-- "About you" (founder, 2026-11-30): four OPTIONAL profile answers that make the data clean and useful: gender, birth year,
-- household size and diet. They are fixed pickers (no free text), never required, and "Prefer not to say" is an empty answer.
-- Private like the other sign-up answers: they are not in the public column grant, so nobody else can read them; the member reads
-- their own through my_profile() and staff through the admin functions. Used only in group totals, never to identify a person.
-- Every change keeps the old answer in profile_about_history (nothing is truly overwritten).
-- The youngest allowed birth year is set when legal confirms the minimum age; until then only "not in the future" is checked.

alter table public.profiles
  add column if not exists gender text check (gender in ('female', 'male')),
  add column if not exists birth_year smallint,
  add column if not exists household_size smallint check (household_size between 1 and 8),  -- 8 means "8 or more"
  add column if not exists diet text[],
  add column if not exists about_done_at timestamptz;  -- saved or skipped once; empty means "not asked yet"

grant update (gender, birth_year, household_size, diet, about_done_at) on public.profiles to authenticated;

-- Diet answers come from one fixed list. "none" (no special diet) stands alone. Stored sorted and without repeats.
create function public.profiles_check_about() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_allowed text[] := array['vegetarian', 'vegan', 'gluten_free', 'dairy_free', 'low_carb', 'none'];
begin
  if new.birth_year is not null and (new.birth_year < 1920 or new.birth_year > extract(year from now())::int) then
    raise exception 'birth year must be between 1920 and this year';
  end if;
  if new.diet is not null then
    if cardinality(new.diet) = 0 then
      new.diet := null;
    else
      if exists (select 1 from unnest(new.diet) d where d is null or d <> all (v_allowed)) then raise exception 'unknown diet answer'; end if;
      new.diet := (select array_agg(distinct d order by d) from unnest(new.diet) d);
      if 'none' = any (new.diet) and cardinality(new.diet) > 1 then raise exception '"none" cannot be combined with another diet'; end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger profiles_check_about before insert or update of birth_year, diet on public.profiles
  for each row execute function public.profiles_check_about();

-- The old answers are kept whenever one of the four changes.
create table public.profile_about_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  changed_at timestamptz not null default now(),
  gender text, birth_year smallint, household_size smallint, diet text[]
);
create index profile_about_history_user on public.profile_about_history (user_id, changed_at);
alter table public.profile_about_history enable row level security;
revoke all on public.profile_about_history from anon, authenticated;

create function public.profiles_keep_about_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (old.gender, old.birth_year, old.household_size, old.diet) is distinct from (new.gender, new.birth_year, new.household_size, new.diet)
     and (old.gender is not null or old.birth_year is not null or old.household_size is not null or old.diet is not null) then
    insert into public.profile_about_history (user_id, gender, birth_year, household_size, diet)
      values (old.id, old.gender, old.birth_year, old.household_size, old.diet);
  end if;
  return new;
end;
$$;
create trigger profiles_keep_about_history after update of gender, birth_year, household_size, diet on public.profiles
  for each row execute function public.profiles_keep_about_history();
