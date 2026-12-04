-- Rolls back 0095_food_master.sql. Does NOT touch posts, recipes or any member data. Recipe lines and the master lists are removed.
-- Run only if the ingredient search must be removed completely; switching the control OFF is usually enough.
drop trigger if exists recipe_lines_sync_trg on public.posts;
drop function if exists public.recipe_lines_sync();
drop function if exists public.recipe_lines_write(uuid, jsonb);
drop function if exists public.admin_food_import(text, jsonb);
drop function if exists public.admin_food_resolve(text, text, text, text, text, text, text, text);
drop function if exists public.admin_food_review();
drop function if exists public.admin_food_summary();
drop function if exists public.admin_food_approve_exact();
drop function if exists public.food_index(int);
drop table if exists public.recipe_lines, public.food_ingredient_conversions, public.food_product_market_evidence, public.food_product_ingredients,
  public.food_product_identifiers, public.food_products, public.food_brand_ingredient_candidates, public.food_brand_aliases, public.food_brands,
  public.food_companies, public.food_ingredient_units, public.food_ingredient_redirects, public.food_ingredient_relationships,
  public.food_ingredient_aliases, public.food_ingredients, public.food_units, public.food_categories, public.food_master_meta, public.food_master_log cascade;
drop function if exists public.food_master_audit(), public.food_no_delete(), public.food_no_cycle(), public.food_check_redirect(), public.food_key(text);
delete from public.app_controls where key = 'ingredient_search';
alter table public.app_controls drop constraint app_controls_key_check;
alter table public.app_controls add constraint app_controls_key_check check (key in
  ('ordering_enabled', 'posting_enabled', 'maintenance', 'maintenance_message', 'min_app_version', 'menu_enabled', 'menu_message',
   'pay_through_app', 'app_instapay', 'app_instapay_link', 'menu_mode'));
create or replace function public.app_status()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'maintenance', coalesce((select (value)::text = 'true' from public.app_controls where key = 'maintenance'), false),
    'maintenance_message', (select value #>> '{}' from public.app_controls where key = 'maintenance_message'),
    'min_app_version', coalesce((select value #>> '{}' from public.app_controls where key = 'min_app_version'), ''),
    'ordering_enabled', public.control_on('ordering_enabled'),
    'posting_enabled', public.control_on('posting_enabled'),
    'menu_enabled', public.control_on('menu_enabled'),
    'menu_mode', coalesce((select value #>> '{}' from public.app_controls where key = 'menu_mode'), case when public.control_on('menu_enabled') then 'on' else 'off' end),
    'menu_message', (select value #>> '{}' from public.app_controls where key = 'menu_message'),
    'pay_through_app', public.pay_through_app_on());
$$;
create or replace function public.admin_set_control(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_ended int := 0;
begin
  if p_key in ('ordering_enabled', 'posting_enabled', 'menu_enabled') then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
  elsif p_key = 'menu_mode' then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') not in ('on', 'off', 'competition') then raise exception 'choose on, off or competition'; end if;
  elsif p_key = 'menu_message' then
    perform public.require_staff(array['owner', 'moderator']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) not between 3 and 300 then raise exception 'write a message of 3 to 300 letters'; end if;
  elsif p_key = 'maintenance' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
  elsif p_key = 'maintenance_message' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) not between 3 and 300 then raise exception 'write a message of 3 to 300 letters'; end if;
  elsif p_key = 'min_app_version' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^([0-9]+(\.[0-9]+){0,2})?$' then raise exception 'use a version like 1.0.2, or leave it empty'; end if;
  elsif p_key = 'pay_through_app' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
    if p_value = 'true'::jsonb and char_length(btrim(coalesce((select value #>> '{}' from public.app_controls where key = 'app_instapay'), ''))) < 3 then
      raise exception 'add tabkheen A''s InstaPay address first';
    end if;
  elsif p_key = 'app_instapay' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) > 60
       or (char_length(btrim(p_value #>> '{}')) between 1 and 2) then
      raise exception 'write the InstaPay address (3 to 60 letters), or leave it empty';
    end if;
    p_value := to_jsonb(btrim(p_value #>> '{}'));
  elsif p_key = 'app_instapay_link' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'string' or char_length(btrim(p_value #>> '{}')) > 200
       or (btrim(p_value #>> '{}') <> '' and btrim(p_value #>> '{}') !~ '^https://ipn\.eg/[A-Za-z0-9._/-]+$') then
      raise exception 'paste the InstaPay payment link (it starts with https://ipn.eg/), or leave it empty';
    end if;
    p_value := to_jsonb(btrim(p_value #>> '{}'));
  else
    raise exception 'unknown control';
  end if;
  select value into v_old from public.app_controls where key = p_key;
  update public.app_controls set value = p_value, updated_by = auth.uid(), updated_at = now() where key = p_key;
  -- The two menu keys stay in step: "menu_enabled" is true only for mode "on".
  if p_key = 'menu_mode' then
    update public.app_controls set value = to_jsonb((p_value #>> '{}') = 'on'), updated_by = auth.uid(), updated_at = now() where key = 'menu_enabled';
  elsif p_key = 'menu_enabled' then
    update public.app_controls set value = case when p_value = 'true'::jsonb then '"on"'::jsonb else '"off"'::jsonb end, updated_by = auth.uid(), updated_at = now() where key = 'menu_mode';
  end if;
  -- Switching the menu off (or to competition) also ends today's dishes that are still open (orders already placed are not touched).
  if (p_key = 'menu_enabled' and p_value = 'false'::jsonb) or (p_key = 'menu_mode' and (p_value #>> '{}') <> 'on') then
    update public.posts set expires_at = now() where kind = 'cooking_today' and expires_at > now();
    get diagnostics v_ended = row_count;
  end if;
  perform public.log_admin_action('control_changed', 'control', p_key, null, jsonb_build_object('from', v_old, 'to', p_value, 'dishes_ended', v_ended));
end;
$$;
