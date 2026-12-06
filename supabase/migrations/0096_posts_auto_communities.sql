-- A post goes to every community its author has joined, automatically. Members cannot choose or change this (founder, 2026-12-06).
-- It is done in the database, so it is the same on iPhone, Android and the website, and older app versions that still send a
-- community are simply overridden. posts.community_ids is the list; community_id stays the first of them (older app versions read it).
-- No communities joined = public (Nearby), as before. Joining or leaving a community updates the member's existing posts too, so
-- "the posts of a community" always means "the posts of its members". Every change is in the audit log (audit_posts).

create or replace function public.member_community_ids(p_user uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(community_id order by joined_at, community_id), '{}'::uuid[])
    from public.community_members where user_id = p_user;
$$;
revoke all on function public.member_community_ids(uuid) from public, anon, authenticated;

-- New posts: always the author's communities. An edit by the author cannot change the list either.
create or replace function public.posts_auto_communities() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid[];
begin
  if tg_op = 'UPDATE' and (auth.uid() is distinct from new.author_id) then
    return new; -- staff or the joining / leaving triggers below manage it
  end if;
  v := public.member_community_ids(new.author_id);
  new.community_ids := v;
  new.community_id := v[1];
  return new;
end;
$$;
-- Named so it runs before posts_sync_communities (triggers run in name order).
drop trigger if exists posts_auto_communities on public.posts;
create trigger posts_auto_communities before insert or update of community_id, community_ids on public.posts
  for each row execute function public.posts_auto_communities();

-- Joining or leaving a community: refresh that member's existing posts.
create or replace function public.posts_refresh_communities() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u uuid := coalesce(new.user_id, old.user_id); v uuid[];
begin
  v := public.member_community_ids(u);
  update public.posts set community_ids = v, community_id = v[1]
   where author_id = u and not (coalesce(community_ids,'{}') @> v and coalesce(community_ids,'{}') <@ v);
  return null;
end;
$$;
drop trigger if exists community_members_refresh_posts on public.community_members;
create trigger community_members_refresh_posts after insert or delete on public.community_members
  for each row execute function public.posts_refresh_communities();

-- The lists are compared as sets: posts_sync_communities re-sorts community_ids, so the order is not meaningful.
-- One-time catch-up for the posts that already exist.
update public.posts set community_ids = public.member_community_ids(author_id), community_id = (public.member_community_ids(author_id))[1]
 where not (coalesce(community_ids,'{}') @> public.member_community_ids(author_id) and coalesce(community_ids,'{}') <@ public.member_community_ids(author_id));
