-- Which posts each member has seen on Home, kept on the server so the feed does not repeat after a new phone or reinstall.
-- One row per member and post (first and latest time seen, and how many times).
create table if not exists public.post_seen (
  user_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  times int not null default 1,
  primary key (user_id, post_id)
);
create index if not exists post_seen_user_recent on public.post_seen (user_id, last_seen_at desc);

alter table public.post_seen enable row level security;
drop policy if exists post_seen_own_read on public.post_seen;
create policy post_seen_own_read on public.post_seen for select using (user_id = auth.uid());

-- Members write only through this function: it records the caller's own views and ignores anything else.
create or replace function public.mark_posts_seen(p_posts uuid[])
returns void language sql security definer set search_path = public as $$
  insert into public.post_seen (user_id, post_id)
  select auth.uid(), p.id from public.posts p where p.id = any (p_posts) and auth.uid() is not null
  on conflict (user_id, post_id) do update set last_seen_at = now(), times = public.post_seen.times + 1;
$$;
revoke all on function public.mark_posts_seen(uuid[]) from public;
grant execute on function public.mark_posts_seen(uuid[]) to authenticated;
