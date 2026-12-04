-- Official rules for each competition, written by the owner in the admin page and shown in the app (Competition > Rules).
-- Nothing is invented by the app: every line a member reads comes from these fields. Fields left empty are simply not shown.
-- Changes are logged with before and after; changing the rules of a competition that has started needs a written reason.
alter table public.competitions
  add column if not exists rules_organizer text,
  add column if not exists rules_min_age int,
  add column if not exists rules_contact text,
  add column if not exists rules_prize text,
  add column if not exists rules_en text,
  add column if not exists rules_ar text,
  add column if not exists results_at timestamptz;

create or replace function public.admin_save_competition_rules(
  p_id uuid, p_organizer text, p_min_age int, p_contact text, p_prize text, p_rules_en text, p_rules_ar text, p_results_at timestamptz, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.competitions;
  v_new jsonb;
begin
  perform public.require_staff(array['owner']);
  select * into v_old from public.competitions where id = p_id and cancelled_at is null;
  if v_old.id is null then raise exception 'competition not found'; end if;
  if v_old.ends_at <= now() then raise exception 'this competition has ended and can no longer be changed'; end if;
  if v_old.starts_at <= now() and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'this competition has started: write why you are changing the rules'; end if;
  if char_length(coalesce(p_organizer, '')) > 120 then raise exception 'organizer name: 120 letters at most'; end if;
  if p_min_age is not null and p_min_age not between 13 and 99 then raise exception 'minimum age: a number from 13 to 99, or leave it empty'; end if;
  if char_length(coalesce(p_contact, '')) > 300 then raise exception 'how winners are contacted: 300 letters at most'; end if;
  if char_length(coalesce(p_prize, '')) > 500 then raise exception 'prize: 500 letters at most'; end if;
  if char_length(coalesce(p_rules_en, '')) > 6000 or char_length(coalesce(p_rules_ar, '')) > 6000 then raise exception 'rules text: 6000 letters at most per language'; end if;
  if p_results_at is not null and p_results_at < v_old.ends_at then raise exception 'winners are announced after the competition ends'; end if;

  update public.competitions set
    rules_organizer = nullif(btrim(coalesce(p_organizer, '')), ''),
    rules_min_age = p_min_age,
    rules_contact = nullif(btrim(coalesce(p_contact, '')), ''),
    rules_prize = nullif(btrim(coalesce(p_prize, '')), ''),
    rules_en = nullif(btrim(coalesce(p_rules_en, '')), ''),
    rules_ar = nullif(btrim(coalesce(p_rules_ar, '')), ''),
    results_at = p_results_at,
    updated_at = now()
  where id = p_id;

  v_new := jsonb_build_object('organizer', nullif(btrim(coalesce(p_organizer, '')), ''), 'min_age', p_min_age,
    'contact', nullif(btrim(coalesce(p_contact, '')), ''), 'prize', nullif(btrim(coalesce(p_prize, '')), ''),
    'rules_en', nullif(btrim(coalesce(p_rules_en, '')), ''), 'rules_ar', nullif(btrim(coalesce(p_rules_ar, '')), ''), 'results_at', p_results_at);
  perform public.log_admin_action('competition_rules_changed', 'competition', p_id::text, nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('from', jsonb_build_object('organizer', v_old.rules_organizer, 'min_age', v_old.rules_min_age, 'contact', v_old.rules_contact,
      'prize', v_old.rules_prize, 'rules_en', v_old.rules_en, 'rules_ar', v_old.rules_ar, 'results_at', v_old.results_at), 'to', v_new));
end;
$$;

-- Anyone signed in (members read it in the app, the admin page reads it to edit): the rules of one competition.
create or replace function public.competition_rules(p_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'starts_at', c.starts_at, 'ends_at', c.ends_at, 'results_at', c.results_at,
    'organizer', c.rules_organizer, 'min_age', c.rules_min_age, 'contact', c.rules_contact, 'prize', c.rules_prize,
    'rules_en', c.rules_en, 'rules_ar', c.rules_ar)
  from public.competitions c where c.id = p_id and c.cancelled_at is null;
$$;

revoke all on function public.admin_save_competition_rules(uuid, text, int, text, text, text, text, timestamptz, text),
  public.competition_rules(uuid) from public, anon;
grant execute on function public.admin_save_competition_rules(uuid, text, int, text, text, text, text, timestamptz, text),
  public.competition_rules(uuid) to authenticated;
