-- Competition banners (founder, 2026-11-29): a banner can be a picture only, with no name and no line.
-- Rule: a banner has a picture, or it has a name (2 to 40 letters) and a line (3 to 120 letters). When it has a picture,
-- the name and the line may be empty (stored as empty text, never null, so every report reads the same shape).

alter table public.competition_banners drop constraint competition_banners_title_check;
alter table public.competition_banners drop constraint competition_banners_body_check;
alter table public.competition_banners
  add constraint competition_banners_title_check check (char_length(btrim(title)) = 0 or char_length(btrim(title)) between 2 and 40),
  add constraint competition_banners_body_check check (char_length(btrim(body)) = 0 or char_length(btrim(body)) between 3 and 120),
  add constraint competition_banners_content check (image_path is not null or (char_length(btrim(title)) >= 2 and char_length(btrim(body)) >= 3));

create or replace function public.admin_save_banner(
  p_id uuid, p_competition uuid, p_kind text, p_title text, p_body text, p_url text, p_image text, p_position int, p_active boolean)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_old public.competition_banners;
  v_t text := btrim(coalesce(p_title, ''));
  v_b text := btrim(coalesce(p_body, ''));
  v_u text := nullif(btrim(coalesce(p_url, '')), '');
  v_i text := nullif(btrim(coalesce(p_image, '')), '');
begin
  perform public.require_staff(array['owner']);
  if not exists (select 1 from public.competitions where id = p_competition and cancelled_at is null and ends_at > now()) then raise exception 'competition not found, or it has ended'; end if;
  if p_kind not in ('sponsor', 'announcement') then raise exception 'choose sponsor or announcement'; end if;
  if v_i is null and char_length(v_t) = 0 and char_length(v_b) = 0 then raise exception 'add a picture, or a name and a line'; end if;
  if v_i is null or char_length(v_t) > 0 then
    if char_length(v_t) not between 2 and 40 then raise exception 'the name needs 2 to 40 letters'; end if;
  end if;
  if v_i is null or char_length(v_b) > 0 then
    if char_length(v_b) not between 3 and 120 then raise exception 'the line needs 3 to 120 letters'; end if;
  end if;
  if v_u is not null and v_u !~ '^https://[^ ]{4,250}$' then raise exception 'the link must start with https://'; end if;
  if v_i is not null and v_i !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$' then raise exception 'the picture must be an uploaded file'; end if;
  if p_position is null or p_position not between 0 and 99 then raise exception 'the order number is 0 to 99'; end if;
  if v_id is null then
    if (select count(*) from public.competition_banners where competition_id = p_competition and removed_at is null) >= 10 then raise exception 'a competition can have at most 10 banners'; end if;
    insert into public.competition_banners (competition_id, kind, title, body, link_url, image_path, position, active, created_by)
      values (p_competition, p_kind, v_t, v_b, v_u, v_i, p_position, coalesce(p_active, true), auth.uid()) returning id into v_id;
    perform public.log_admin_action('competition_banner_added', 'competition_banner', v_id::text, null,
      jsonb_build_object('competition', p_competition, 'kind', p_kind, 'title', v_t, 'body', v_b, 'link_url', v_u, 'image_path', v_i, 'position', p_position, 'active', coalesce(p_active, true)));
  else
    select * into v_old from public.competition_banners where id = v_id and competition_id = p_competition and removed_at is null;
    if v_old.id is null then raise exception 'banner not found'; end if;
    update public.competition_banners set kind = p_kind, title = v_t, body = v_b, link_url = v_u, image_path = v_i, position = p_position, active = coalesce(p_active, true), updated_at = now() where id = v_id;
    perform public.log_admin_action('competition_banner_changed', 'competition_banner', v_id::text, null,
      jsonb_build_object('from', to_jsonb(v_old), 'to', jsonb_build_object('kind', p_kind, 'title', v_t, 'body', v_b, 'link_url', v_u, 'image_path', v_i, 'position', p_position, 'active', coalesce(p_active, true))));
  end if;
  return v_id;
end;
$$;
