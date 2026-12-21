-- Crave: an optional 1 to 5 "how much do you crave this?" swipe on a dish post. It is separate from likes and never counts toward the
-- competition. One current rating per member per post (a member can change or remove it). A member's rating is private to them;
-- anything shown or reported to others is grouped, and a group under 5 members is never returned.

create table if not exists public.post_crave (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  rating     smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_crave_user_idx on public.post_crave (user_id, updated_at desc);

alter table public.post_crave enable row level security;
revoke all on public.post_crave from anon, authenticated;
grant select, insert, update, delete on public.post_crave to authenticated;

-- A member sees and changes only their own rating, and cannot rate their own post.
create policy "crave read own" on public.post_crave for select to authenticated using (user_id = auth.uid());
create policy "crave add" on public.post_crave for insert to authenticated
  with check (user_id = auth.uid() and not exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));
create policy "crave change" on public.post_crave for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and not exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));
create policy "crave remove" on public.post_crave for delete to authenticated using (user_id = auth.uid());

create or replace function public.post_crave_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger post_crave_touch before update on public.post_crave
  for each row execute function public.post_crave_touch();

-- Every change is kept in the audit trail, like the other member data (0052).
create trigger audit_post_crave after insert or update or delete on public.post_crave
  for each row execute function public.audit_row();

-- Staff view, per post: how many different members rated, the average, the share who rated 4 or 5 and the spread. A member counts once
-- (their current rating). A post with fewer than 5 members rating it is left out. No names or individual ratings come back.
create or replace function public.admin_crave_by_post(p_days integer default 30)
returns table (post_id uuid, raters integer, avg_rating numeric, high_pct integer, r1 integer, r2 integer, r3 integer, r4 integer, r5 integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner']);
  return query
    select c.post_id,
           count(*)::int,
           round(avg(c.rating)::numeric, 2),
           round(100.0 * count(*) filter (where c.rating >= 4) / count(*))::int,
           (count(*) filter (where c.rating = 1))::int, (count(*) filter (where c.rating = 2))::int,
           (count(*) filter (where c.rating = 3))::int, (count(*) filter (where c.rating = 4))::int,
           (count(*) filter (where c.rating = 5))::int
      from public.post_crave c
     where c.updated_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
     group by c.post_id
    having count(*) >= 5
     order by count(*) desc;
end;
$$;
revoke all on function public.admin_crave_by_post(integer) from public, anon;
grant execute on function public.admin_crave_by_post(integer) to authenticated;

insert into public.app_event_types (name, description) values
  ('crave_swipe_started', 'A member started a Crave swipe on a post (type = post, id = post id)'),
  ('crave_swipe_cancelled', 'A Crave swipe was cancelled before the finger lifted (type = post, id = post id)'),
  ('crave_rating_submitted', 'A first Crave rating was saved (value = 1 to 5, id = post id)'),
  ('crave_rating_updated', 'A Crave rating was changed (value = new rating 1 to 5, id = post id)'),
  ('crave_rating_removed', 'A Crave rating was removed (id = post id)'),
  ('crave_rating_failed', 'Saving a Crave rating failed (value = the rating tried, id = post id)')
on conflict do nothing;
