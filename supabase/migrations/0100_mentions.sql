-- Tagging: a member types @username in a comment or a post caption and that member is told ("mentioned", Inbox > Notifications,
-- banner, phone alert). Written by triggers, like every other notification. Nothing new is stored on the post or comment:
-- the @username stays in the text. Rules: at most 5 people per text; never yourself; never someone who blocked you;
-- someone already told about the same comment (post owner, person replied to) is not told twice;
-- editing a caption never tells the same person twice.

create function public.notify_mentions(p_text text, p_from uuid, p_post uuid, p_post_author uuid, p_comment uuid, p_skip uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_text is null or position('@' in p_text) = 0 then return; end if;
  for r in
    select distinct pr.id
      from public.profiles pr
      join (
        select t as username from (
          select m[1] as t from regexp_matches(lower(p_text), '(?:^|[^a-z0-9._])@([a-z0-9._]{3,20})', 'g') m limit 5) a
        union
        select rtrim(t, '.') from (
          select m[1] as t from regexp_matches(lower(p_text), '(?:^|[^a-z0-9._])@([a-z0-9._]{3,20})', 'g') m limit 5) b
      ) u on u.username = pr.username
     where pr.id <> p_from and not (pr.id = any(array_remove(coalesce(p_skip, '{}'::uuid[]), null)))
  loop
    if exists (select 1 from public.blocks b where b.blocker_id = r.id and b.blocked_id = p_from) then continue; end if;
    if exists (select 1 from public.notifications n
                where n.user_id = r.id and n.kind = 'mentioned' and n.payload ->> 'from' = p_from::text
                  and n.payload ->> 'ref' = p_post::text and coalesce(n.payload ->> 'comment_id', '') = coalesce(p_comment::text, '')) then continue; end if;
    insert into public.notifications (user_id, kind, payload)
      values (r.id, 'mentioned', jsonb_strip_nulls(jsonb_build_object(
        'from', p_from, 'ref', p_post, 'profile_id', p_post_author, 'comment_id', p_comment, 'text', left(p_text, 140))));
  end loop;
end;
$$;

create function public.notify_comment_mentions() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_author uuid;
  v_replied uuid;
begin
  select author_id into v_author from public.posts where id = new.post_id;
  if v_author is null then return new; end if;
  if new.reply_to_id is not null then select author_id into v_replied from public.comments where id = new.reply_to_id; end if;
  perform public.notify_mentions(new.body, new.author_id, new.post_id, v_author, new.id, array[v_author, v_replied]);
  return new;
end;
$$;

create trigger comments_notify_mentions after insert on public.comments
  for each row execute function public.notify_comment_mentions();

create function public.notify_post_mentions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify_mentions(new.caption, new.author_id, new.id, new.author_id, null, null);
  return new;
end;
$$;

create trigger posts_notify_mentions after insert or update of caption on public.posts
  for each row execute function public.notify_post_mentions();

revoke execute on function public.notify_mentions(text, uuid, uuid, uuid, uuid, uuid[]), public.notify_comment_mentions(), public.notify_post_mentions() from public, anon, authenticated;
