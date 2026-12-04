-- Food master data and recipe lines (founder, 2026-12-04; built from the "Tabkheen A Master Data Catalogue V2.0" contract).
-- What this adds, in plain words:
--  1. Master lists: categories, ingredients (English + Arabic names), search spellings (aliases), units, companies, brands.
--     Members never read these tables directly: the app asks food_index() for one compact copy it keeps on the phone.
--  2. recipe_lines: one row per ingredient line of a recipe (ingredient, quantity, unit and brand are all optional).
--     It is filled automatically from the recipe a member already saves on the post, so publishing works exactly as before.
--     Old lines are marked "legacy_unmatched" and are never rewritten. Each save is a new revision; old revisions are kept.
--  3. Review lists for staff: new ingredient words and brand words that members typed and nothing matched.
--  4. Product, barcode and conversion tables exist but stay EMPTY until real Egyptian market evidence is entered.
--  5. A switch (ingredient_search, OFF) so the new search screen can be turned on or off without an app update.
-- Safe to run once. Rolling back: supabase/rollbacks/0095_food_master_down.sql (does not touch posts or recipes).
-- Nothing here holds names, emails, phone numbers or coordinates. Company/brand ownership and SKUs are NOT verified.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- 1) The search key (same rules as the contract; the app uses the identical rules on the phone).
create or replace function public.food_key(p text)
returns text
language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(
      translate(regexp_replace(lower(normalize(coalesce(p, ''), NFKC)), '[ً-ٰٟـ]', '', 'g'), 'أإآٱىةؤئ', 'اااايهوي'),
      '[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E -¿،؛؟‐-‧]', ' ', 'g'),
    '\s+', ' ', 'g'));
$$;

-- 2) Master tables.
create table public.food_categories (
  category_id text primary key,
  name_en text not null, name_ar text not null,
  sort_order int not null default 0,
  parent_category_id text references public.food_categories (category_id),
  edited_by uuid, updated_at timestamptz not null default now()
);
create table public.food_units (
  unit_id text primary key,
  name_en text not null, name_ar text not null,
  dimension text not null check (dimension in ('mass', 'volume', 'count', 'informal', 'qualitative')),
  base_unit_id text references public.food_units (unit_id),
  factor_to_base numeric,            -- only for mass, volume and count; informal and qualitative units have no universal conversion
  aliases jsonb not null default '[]',
  check (dimension in ('informal', 'qualitative') or factor_to_base is not null)
);
create table public.food_ingredients (
  ingredient_id text primary key,
  name_en text not null, name_ar text not null,
  category_id text not null references public.food_categories (category_id),
  subcategory_id text references public.food_categories (category_id),
  status text not null default 'active_seed' check (status in ('active_seed', 'active_reviewed', 'deprecated_redirect', 'retired')),
  origin text not null default 'v2_editorial',
  kind text not null default 'ingredient' check (kind in ('ingredient', 'generic_group')),
  parent_ingredient_id text references public.food_ingredients (ingredient_id),
  base_unit_id text references public.food_units (unit_id),
  review_status text not null default 'editorial_seed_not_market_verified',
  edited_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (parent_ingredient_id is distinct from ingredient_id)
);
create index food_ingredients_parent_idx on public.food_ingredients (parent_ingredient_id);
create table public.food_ingredient_aliases (
  alias_id text primary key,
  ingredient_id text not null references public.food_ingredients (ingredient_id),
  language text not null check (language in ('en', 'ar')),
  display_text text not null, normalized_key text not null,
  alias_type text not null check (alias_type in ('canonical', 'common', 'legacy', 'transliteration', 'member_review')),
  source text not null, status text not null default 'seed' check (status in ('seed', 'reviewed', 'retired')),
  ambiguous boolean not null default false,        -- the same spelling also points to another ingredient: always show choices
  edited_by uuid, created_at timestamptz not null default now()
);
create index food_aliases_key_idx on public.food_ingredient_aliases (normalized_key);
create index food_aliases_ingredient_idx on public.food_ingredient_aliases (ingredient_id);
create index food_aliases_trgm_idx on public.food_ingredient_aliases using gin (normalized_key extensions.gin_trgm_ops);
create table public.food_ingredient_relationships (
  parent_ingredient_id text not null references public.food_ingredients (ingredient_id),
  child_ingredient_id text not null references public.food_ingredients (ingredient_id),
  relation_type text not null,
  is_equivalence boolean not null default false check (not is_equivalence),   -- a rollup for search, never "the same thing"
  primary key (parent_ingredient_id, child_ingredient_id, relation_type),
  check (parent_ingredient_id <> child_ingredient_id)
);
create table public.food_ingredient_redirects (
  old_ingredient_id text primary key references public.food_ingredients (ingredient_id),
  canonical_ingredient_id text not null references public.food_ingredients (ingredient_id),
  reason text, migration_policy text,
  check (old_ingredient_id <> canonical_ingredient_id)
);
create table public.food_ingredient_units (
  ingredient_id text not null references public.food_ingredients (ingredient_id),
  unit_id text not null references public.food_units (unit_id),
  rank int not null, is_default boolean not null default false, conversion_policy text,
  primary key (ingredient_id, unit_id)
);
create table public.food_companies (
  company_id text primary key, name_en text not null,
  status text not null default 'candidate', ownership_status text not null default 'unverified',
  edited_by uuid, updated_at timestamptz not null default now()
);
create table public.food_brands (
  brand_id text primary key,
  name_en text not null, name_ar text,
  company_id_candidate text references public.food_companies (company_id),
  parent_company_candidate text,
  market text not null default 'EG', market_status text not null default 'unverified',
  status text not null default 'candidate' check (status in ('candidate', 'reviewed', 'retired')),
  origin text not null default 'v2_editorial',
  edited_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.food_brand_aliases (
  brand_id text not null references public.food_brands (brand_id),
  language text not null check (language in ('en', 'ar')),
  display_text text not null, normalized_key text not null,
  status text not null default 'candidate',
  primary key (brand_id, language, display_text)
);
create index food_brand_aliases_key_idx on public.food_brand_aliases (normalized_key);
create index food_brand_aliases_trgm_idx on public.food_brand_aliases using gin (normalized_key extensions.gin_trgm_ops);
-- Internal verification queue only: never shown to members, never counted as real use.
create table public.food_brand_ingredient_candidates (
  brand_id text not null references public.food_brands (brand_id),
  ingredient_id text not null references public.food_ingredients (ingredient_id),
  status text not null, source text, display_eligible boolean not null default false,
  primary key (brand_id, ingredient_id)
);
-- Intentionally empty until real products are checked in the Egyptian market. No invented barcodes.
create table public.food_products (
  product_id text primary key,
  brand_id text not null references public.food_brands (brand_id),
  name_en text, name_ar text, product_status text not null default 'unverified',
  primary_ingredient_id text references public.food_ingredients (ingredient_id),
  net_quantity numeric, net_unit_id text references public.food_units (unit_id)
);
create table public.food_product_identifiers (
  product_id text not null references public.food_products (product_id),
  identifier_type text not null, identifier_value text not null,
  verification_status text not null default 'unverified', source_url text,
  primary key (product_id, identifier_type, identifier_value),
  check (identifier_type <> 'gtin' or identifier_value ~ '^[0-9]{8}$|^[0-9]{12,14}$')
);
create table public.food_product_ingredients (
  product_id text not null references public.food_products (product_id),
  ingredient_id text not null references public.food_ingredients (ingredient_id),
  relation_type text not null, verification_status text not null default 'unverified',
  primary key (product_id, ingredient_id, relation_type)
);
create table public.food_product_market_evidence (
  product_id text not null references public.food_products (product_id),
  market text not null default 'EG', source_url text not null, observed_at date not null, evidence_type text not null,
  primary key (product_id, source_url, observed_at)
);
create table public.food_ingredient_conversions (
  ingredient_id text not null references public.food_ingredients (ingredient_id),
  from_unit_id text not null references public.food_units (unit_id),
  to_unit_id text not null references public.food_units (unit_id),
  factor numeric not null check (factor > 0),
  source_url text not null, verification_status text not null default 'unverified',
  primary key (ingredient_id, from_unit_id, to_unit_id)
);

-- Version of the lists, so phones refresh their copy only when something changed.
create table public.food_master_meta (id int primary key check (id = 1), version int not null default 1, updated_at timestamptz not null default now());
insert into public.food_master_meta (id) values (1);

-- Change history for every master table (who, when, before and after). Nothing in the master lists is ever deleted.
create table public.food_master_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid, table_name text not null, row_id text,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data jsonb, new_data jsonb
);
create index food_master_log_row_idx on public.food_master_log (table_name, row_id, at);

create or replace function public.food_master_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
begin
  if current_setting('app.food_import', true) = 'on' then return null; end if;   -- a bulk import writes one summary line instead
  insert into public.food_master_log (actor_id, table_name, row_id, action, old_data, new_data)
  values (auth.uid(), tg_table_name, coalesce(v_new, v_old) ->> tg_argv[0], tg_op, v_old, v_new);
  return null;
end;
$$;
create or replace function public.food_no_delete() returns trigger language plpgsql as $$
begin raise exception 'master data is retired or redirected, never deleted'; end;
$$;
do $$
declare t text; pk text;
begin
  foreach t in array array['food_categories:category_id', 'food_ingredients:ingredient_id', 'food_ingredient_aliases:alias_id', 'food_brands:brand_id', 'food_companies:company_id'] loop
    pk := split_part(t, ':', 2); t := split_part(t, ':', 1);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.food_master_audit(%2$L)', t, pk);
    execute format('create trigger nodelete_%1$s before delete on public.%1$I for each row execute function public.food_no_delete()', t);
  end loop;
end $$;

-- A parent chain can never loop back on itself.
create or replace function public.food_no_cycle() returns trigger language plpgsql set search_path = '' as $$
declare v text := new.parent_ingredient_id; n int := 0;
begin
  while v is not null loop
    if v = new.ingredient_id then raise exception 'an ingredient cannot be its own ancestor'; end if;
    n := n + 1; if n > 50 then raise exception 'ingredient parents nest too deeply'; end if;
    select parent_ingredient_id into v from public.food_ingredients where ingredient_id = v;
  end loop;
  return new;
end;
$$;
create trigger food_ingredients_no_cycle before insert or update of parent_ingredient_id on public.food_ingredients
  for each row when (new.parent_ingredient_id is not null) execute function public.food_no_cycle();

-- A redirect target must itself be a live ingredient (no chains, no loops).
create or replace function public.food_check_redirect() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.food_ingredient_redirects r where r.old_ingredient_id = new.canonical_ingredient_id) then
    raise exception 'redirect target is itself redirected';
  end if;
  return new;
end;
$$;
create trigger food_redirect_check before insert or update on public.food_ingredient_redirects for each row execute function public.food_check_redirect();

-- 3) Recipe lines (transactional, one row per ingredient line, per saved revision).
create table public.recipe_lines (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id),
  revision int not null,
  line_no int not null,
  section text,
  original_text text not null check (char_length(original_text) between 1 and 200),   -- exactly what the member typed or picked
  ingredient_id text references public.food_ingredients (ingredient_id),
  quantity_decimal numeric(14, 4) check (quantity_decimal is null or quantity_decimal >= 0),
  unit_id text references public.food_units (unit_id),
  preparation_note text,
  brand_id text references public.food_brands (brand_id),
  brand_text text,                                  -- a brand the member typed; NOT verified and not counted as a brand until staff match it
  product_id text references public.food_products (product_id),
  match_status text not null check (match_status in ('user_confirmed', 'admin_confirmed', 'pending_review', 'legacy_unmatched', 'rejected_by_staff')),
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  unique (post_id, revision, line_no)
);
create index recipe_lines_post_idx on public.recipe_lines (post_id) where superseded_at is null;
create index recipe_lines_ingredient_idx on public.recipe_lines (ingredient_id) where superseded_at is null;
create index recipe_lines_review_idx on public.recipe_lines (match_status) where superseded_at is null and match_status = 'pending_review';

-- Writes the lines of one recipe as a new revision. The recipe JSON on the post stays the member's own record and is never changed here.
-- The recipe may carry optional parallel lists (same order as "ingredients"): ingredient_ids, quantities, unit_ids, brand_ids, notes.
create or replace function public.recipe_lines_write(p_post uuid, p_recipe jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rev int;
  v_n int; i int;
  v_text text; v_ing text; v_unit text; v_brand text; v_qty numeric; v_section text := null; v_g text;
  v_has_ids boolean;
  v_status text;
begin
  select coalesce(max(revision), 0) into v_rev from public.recipe_lines where post_id = p_post;
  update public.recipe_lines set superseded_at = now() where post_id = p_post and superseded_at is null;
  if p_recipe is null or jsonb_typeof(p_recipe) <> 'object' or jsonb_typeof(p_recipe -> 'ingredients') <> 'array' then return; end if;
  v_rev := v_rev + 1;
  v_has_ids := jsonb_typeof(p_recipe -> 'ingredient_ids') = 'array';
  v_n := least(jsonb_array_length(p_recipe -> 'ingredients'), 200);
  for i in 0 .. v_n - 1 loop
    v_text := left(btrim(coalesce(p_recipe -> 'ingredients' ->> i, '')), 200);
    v_g := btrim(coalesce(p_recipe -> 'groups' ->> i, ''));
    if v_g <> '' then v_section := left(v_g, 50); end if;
    continue when v_text = '';
    -- Only ids that really exist are kept; anything else becomes a plain pending line (nothing is lost, nothing is guessed).
    v_ing := nullif(btrim(coalesce(p_recipe -> 'ingredient_ids' ->> i, '')), '');
    if v_ing is not null and not exists (select 1 from public.food_ingredients where ingredient_id = v_ing) then v_ing := null; end if;
    v_unit := nullif(btrim(coalesce(p_recipe -> 'unit_ids' ->> i, '')), '');
    if v_unit is not null and not exists (select 1 from public.food_units where unit_id = v_unit) then v_unit := null; end if;
    v_brand := nullif(btrim(coalesce(p_recipe -> 'brand_ids' ->> i, '')), '');
    if v_brand is not null and not exists (select 1 from public.food_brands where brand_id = v_brand) then v_brand := null; end if;
    v_qty := case when (p_recipe -> 'quantities' ->> i) ~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then (p_recipe -> 'quantities' ->> i)::numeric end;
    -- "to taste" and "as needed" never carry a number.
    if v_unit is not null and exists (select 1 from public.food_units where unit_id = v_unit and dimension = 'qualitative') then v_qty := null; end if;
    v_status := case when v_ing is not null then 'user_confirmed' when v_has_ids then 'pending_review' else 'legacy_unmatched' end;
    insert into public.recipe_lines (post_id, revision, line_no, section, original_text, ingredient_id, quantity_decimal, unit_id, preparation_note, brand_id, brand_text, match_status)
    values (p_post, v_rev, i + 1, v_section, v_text, v_ing, v_qty, v_unit, nullif(left(btrim(coalesce(p_recipe -> 'notes' ->> i, '')), 100), ''),
            v_brand, nullif(left(btrim(coalesce(p_recipe -> 'brands' ->> i, '')), 60), ''), v_status);
  end loop;
end;
$$;

-- Publishing must never fail because of this: any problem here is only a warning and the post is saved as usual.
create or replace function public.recipe_lines_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.recipe is not distinct from old.recipe then return null; end if;
  begin
    perform public.recipe_lines_write(new.id, new.recipe);
  exception when others then
    raise warning 'recipe_lines_sync skipped for post %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
create trigger recipe_lines_sync_trg after insert or update of recipe on public.posts for each row execute function public.recipe_lines_sync();

-- The recipes that already exist: their lines are copied as typed and marked legacy_unmatched.
select public.recipe_lines_write(id, recipe) from public.posts where recipe is not null;

-- 4) Nobody reads or writes these tables directly.
do $$
declare t text;
begin
  foreach t in array array['food_categories', 'food_units', 'food_ingredients', 'food_ingredient_aliases', 'food_ingredient_relationships',
    'food_ingredient_redirects', 'food_ingredient_units', 'food_companies', 'food_brands', 'food_brand_aliases', 'food_brand_ingredient_candidates',
    'food_products', 'food_product_identifiers', 'food_product_ingredients', 'food_product_market_evidence', 'food_ingredient_conversions',
    'food_master_meta', 'food_master_log', 'recipe_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.food_master_log_id_seq from anon, authenticated;

-- 5) What the phone downloads: one compact copy of the lists, refreshed only when the version changes.
-- Redirected ingredients are not offered; their spellings point at the ingredient they were merged into. Brand candidates are offered by NAME only.
create or replace function public.food_index(p_since int default 0)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_ver int;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select version into v_ver from public.food_master_meta where id = 1;
  if p_since = v_ver then return jsonb_build_object('version', v_ver, 'unchanged', true); end if;
  return jsonb_build_object(
    'version', v_ver,
    'categories', (select coalesce(jsonb_agg(jsonb_build_array(category_id, name_en, name_ar, sort_order, parent_category_id) order by sort_order), '[]') from public.food_categories),
    'units', (select coalesce(jsonb_agg(jsonb_build_array(unit_id, name_en, name_ar, dimension, factor_to_base, aliases) order by unit_id), '[]') from public.food_units),
    -- id, English, Arabic, category, kind, parent, popularity (distinct recipes that confirmed it, current revision)
    'ingredients', (select coalesce(jsonb_agg(jsonb_build_array(i.ingredient_id, i.name_en, i.name_ar, i.category_id, i.kind, i.parent_ingredient_id,
        coalesce((select count(distinct l.post_id) from public.recipe_lines l where l.ingredient_id = i.ingredient_id and l.superseded_at is null and l.match_status in ('user_confirmed', 'admin_confirmed')), 0)) order by i.ingredient_id), '[]')
      from public.food_ingredients i where i.status in ('active_seed', 'active_reviewed')),
    -- ingredient, language, spelling, search key, ambiguous
    'aliases', (select coalesce(jsonb_agg(jsonb_build_array(coalesce(r.canonical_ingredient_id, a.ingredient_id), a.language, a.display_text, a.normalized_key, a.ambiguous) order by a.alias_id), '[]')
      from public.food_ingredient_aliases a left join public.food_ingredient_redirects r on r.old_ingredient_id = a.ingredient_id
      where a.status <> 'retired'),
    -- the units suggested for each ingredient, best first
    'ingredient_units', (select coalesce(jsonb_object_agg(x.ingredient_id, x.units), '{}') from
      (select iu.ingredient_id, jsonb_agg(iu.unit_id order by iu.rank) units from public.food_ingredient_units iu group by iu.ingredient_id) x),
    'brands', (select coalesce(jsonb_agg(jsonb_build_array(brand_id, name_en, name_ar) order by brand_id), '[]') from public.food_brands where status <> 'retired'),
    'brand_aliases', (select coalesce(jsonb_agg(jsonb_build_array(ba.brand_id, ba.display_text, ba.normalized_key) order by ba.brand_id, ba.language), '[]')
      from public.food_brand_aliases ba join public.food_brands b on b.brand_id = ba.brand_id where b.status <> 'retired'));
end;
$$;

-- 6) Staff review lists: words members typed that nothing matched. Suggestions are labelled suggestions; nothing is applied until staff tap.
create or replace function public.admin_food_review()
returns table (kind text, text_key text, sample_text text, lines bigint, posts bigint, suggestion_id text, suggestion_name text, suggestion_score real)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return query
    with g as (
      select 'ingredient'::text k, public.food_key(l.original_text) key, min(l.original_text) sample, count(*) n, count(distinct l.post_id) p
        from public.recipe_lines l where l.superseded_at is null and l.match_status = 'pending_review' group by 2
      union all
      select 'brand', public.food_key(l.brand_text), min(l.brand_text), count(*), count(distinct l.post_id)
        from public.recipe_lines l where l.superseded_at is null and l.brand_id is null and l.brand_text is not null
          and l.match_status <> 'rejected_by_staff' and public.food_key(l.brand_text) <> '' group by 2)
    select g.k, g.key, g.sample, g.n, g.p, s.id, s.nm, s.sc
      from g left join lateral (
        select * from (
          select a.ingredient_id id, i.name_en nm, extensions.similarity(a.normalized_key, g.key) sc
            from public.food_ingredient_aliases a join public.food_ingredients i on i.ingredient_id = a.ingredient_id
           where g.k = 'ingredient' and a.status <> 'retired' and a.normalized_key operator(extensions.%) g.key
          union all
          select ba.brand_id, b.name_en, extensions.similarity(ba.normalized_key, g.key)
            from public.food_brand_aliases ba join public.food_brands b on b.brand_id = ba.brand_id
           where g.k = 'brand' and ba.normalized_key operator(extensions.%) g.key) m
        order by sc desc limit 1) s on true
     order by g.n desc, g.key;
end;
$$;

-- Staff: answer one review line. alias = the typed words become a spelling of an existing item; new = add it as a new item; reject = keep the text, never offer it again.
create or replace function public.admin_food_resolve(
  p_kind text, p_key text, p_action text, p_target text default null, p_new_en text default null, p_new_ar text default null, p_new_category text default null, p_reason text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_sample text; v_n int := 0; v_id text; v_lang text;
begin
  perform public.require_staff(array['owner', 'moderator']);
  if p_kind not in ('ingredient', 'brand') or p_action not in ('alias', 'new', 'reject') then raise exception 'choose ingredient or brand, and alias, new or reject'; end if;
  if p_kind = 'ingredient' then
    select min(original_text) into v_sample from public.recipe_lines where superseded_at is null and match_status = 'pending_review' and public.food_key(original_text) = p_key;
  else
    select min(brand_text) into v_sample from public.recipe_lines where superseded_at is null and brand_id is null and brand_text is not null and public.food_key(brand_text) = p_key;
  end if;
  if v_sample is null then raise exception 'nothing to review for this text (already answered)'; end if;
  v_lang := case when v_sample ~ '[؀-ۿ]' then 'ar' else 'en' end;

  if p_action = 'new' then
    if p_kind = 'ingredient' then
      if char_length(btrim(coalesce(p_new_en, ''))) < 2 or char_length(btrim(coalesce(p_new_ar, ''))) < 2 then raise exception 'write the English and the Arabic name'; end if;
      if not exists (select 1 from public.food_categories where category_id = p_new_category) then raise exception 'choose a category'; end if;
      v_id := 'ing_m_' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
      insert into public.food_ingredients (ingredient_id, name_en, name_ar, category_id, status, origin, kind, review_status, edited_by)
        values (v_id, btrim(p_new_en), btrim(p_new_ar), p_new_category, 'active_reviewed', 'member_review', 'ingredient', 'staff_added_from_member_text', auth.uid());
      insert into public.food_ingredient_aliases (alias_id, ingredient_id, language, display_text, normalized_key, alias_type, source, status, edited_by) values
        ('al_m_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), v_id, 'en', btrim(p_new_en), public.food_key(p_new_en), 'canonical', 'member_review', 'reviewed', auth.uid()),
        ('al_m_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), v_id, 'ar', btrim(p_new_ar), public.food_key(p_new_ar), 'canonical', 'member_review', 'reviewed', auth.uid());
    else
      if char_length(btrim(coalesce(p_new_en, ''))) < 2 then raise exception 'write the brand name'; end if;
      v_id := 'br_m_' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
      insert into public.food_brands (brand_id, name_en, name_ar, status, origin, edited_by) values (v_id, btrim(p_new_en), nullif(btrim(coalesce(p_new_ar, '')), ''), 'reviewed', 'member_review', auth.uid());
      insert into public.food_brand_aliases (brand_id, language, display_text, normalized_key, status) values (v_id, 'en', btrim(p_new_en), public.food_key(p_new_en), 'reviewed') on conflict do nothing;
      if nullif(btrim(coalesce(p_new_ar, '')), '') is not null then
        insert into public.food_brand_aliases (brand_id, language, display_text, normalized_key, status) values (v_id, 'ar', btrim(p_new_ar), public.food_key(p_new_ar), 'reviewed') on conflict do nothing;
      end if;
    end if;
    p_target := v_id;
  elsif p_action = 'alias' then
    if p_kind = 'ingredient' then
      if not exists (select 1 from public.food_ingredients where ingredient_id = p_target and status in ('active_seed', 'active_reviewed')) then raise exception 'choose the ingredient this spelling belongs to'; end if;
      insert into public.food_ingredient_aliases (alias_id, ingredient_id, language, display_text, normalized_key, alias_type, source, status, edited_by)
        values ('al_m_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), p_target, v_lang, left(v_sample, 120), p_key, 'member_review', 'member_review', 'reviewed', auth.uid());
      -- If another ingredient already uses this spelling, both are flagged so members always see the choices.
      update public.food_ingredient_aliases set ambiguous = true
       where normalized_key = p_key and (select count(distinct ingredient_id) from public.food_ingredient_aliases x where x.normalized_key = p_key and x.status <> 'retired') > 1;
    else
      if not exists (select 1 from public.food_brands where brand_id = p_target and status <> 'retired') then raise exception 'choose the brand this spelling belongs to'; end if;
      insert into public.food_brand_aliases (brand_id, language, display_text, normalized_key, status) values (p_target, v_lang, left(v_sample, 120), p_key, 'reviewed') on conflict do nothing;
    end if;
  end if;

  if p_kind = 'ingredient' then
    update public.recipe_lines set
        ingredient_id = case when p_action = 'reject' then null else p_target end,
        match_status = case when p_action = 'reject' then 'rejected_by_staff' else 'admin_confirmed' end
      where superseded_at is null and match_status = 'pending_review' and public.food_key(original_text) = p_key;
  elsif p_action = 'reject' then
    update public.recipe_lines set match_status = case when ingredient_id is null then 'rejected_by_staff' else match_status end, brand_text = null
      where superseded_at is null and brand_id is null and public.food_key(brand_text) = p_key;
  else
    update public.recipe_lines set brand_id = p_target where superseded_at is null and brand_id is null and public.food_key(brand_text) = p_key;
  end if;
  get diagnostics v_n = row_count;
  update public.food_master_meta set version = version + 1, updated_at = now() where id = 1;
  perform public.log_admin_action('food_review_answered', p_kind, p_key, nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('action', p_action, 'target', p_target, 'sample', v_sample, 'lines', v_n));
  return v_n;
end;
$$;

-- 7) Owner only: load the catalogue file from the admin page, one table at a time. Safe to run again: the same ids are updated in place,
-- rows staff have edited are left alone, and nothing is ever deleted. Bad references are refused (no orphans).
create or replace function public.admin_food_import(p_table text, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n int := 0;
begin
  perform public.require_staff(array['owner']);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1500 then raise exception 'send at most 1500 rows at a time'; end if;
  perform set_config('app.food_import', 'on', true);
  if p_table = 'categories' then
    insert into public.food_categories (category_id, name_en, name_ar, sort_order)
      select r.category_id, r.name_en, r.name_ar, coalesce(r.sort_order, 0) from jsonb_to_recordset(p_rows) r (category_id text, name_en text, name_ar text, sort_order int)
      on conflict (category_id) do update set name_en = excluded.name_en, name_ar = excluded.name_ar, sort_order = excluded.sort_order, updated_at = now() where public.food_categories.edited_by is null;
    update public.food_categories c set parent_category_id = r.parent_category_id
      from jsonb_to_recordset(p_rows) r (category_id text, parent_category_id text) where c.category_id = r.category_id and r.parent_category_id is not null and c.edited_by is null;
  elsif p_table = 'measurement_units' then
    insert into public.food_units (unit_id, name_en, name_ar, dimension, factor_to_base, aliases)
      select r.unit_id, r.name_en, r.name_ar, r.dimension, r.factor_to_base, coalesce(r.aliases, '[]') from jsonb_to_recordset(p_rows) r (unit_id text, name_en text, name_ar text, dimension text, factor_to_base numeric, aliases jsonb)
      on conflict (unit_id) do update set name_en = excluded.name_en, name_ar = excluded.name_ar, dimension = excluded.dimension, factor_to_base = excluded.factor_to_base, aliases = excluded.aliases;
    update public.food_units u set base_unit_id = r.base_unit_id from jsonb_to_recordset(p_rows) r (unit_id text, base_unit_id text) where u.unit_id = r.unit_id and r.base_unit_id is not null;
  elsif p_table = 'ingredients' then
    -- Parents are set later (table ingredient_parents), so the order of rows does not matter.
    insert into public.food_ingredients (ingredient_id, name_en, name_ar, category_id, subcategory_id, status, origin, kind, base_unit_id, review_status)
      select r.ingredient_id, r.name_en, r.name_ar, r.category_id, r.subcategory_id, r.status, r.origin, r.kind, r.base_unit_id, r.review_status
        from jsonb_to_recordset(p_rows) r (ingredient_id text, name_en text, name_ar text, category_id text, subcategory_id text, status text, origin text, kind text, base_unit_id text, review_status text)
      on conflict (ingredient_id) do update set name_en = excluded.name_en, name_ar = excluded.name_ar, category_id = excluded.category_id, subcategory_id = excluded.subcategory_id,
        status = excluded.status, kind = excluded.kind, base_unit_id = excluded.base_unit_id, updated_at = now() where public.food_ingredients.edited_by is null;
  elsif p_table = 'ingredient_parents' then
    update public.food_ingredients i set parent_ingredient_id = r.parent_ingredient_id
      from jsonb_to_recordset(p_rows) r (ingredient_id text, parent_ingredient_id text) where i.ingredient_id = r.ingredient_id and r.parent_ingredient_id is not null and i.edited_by is null;
  elsif p_table = 'ingredient_aliases' then
    insert into public.food_ingredient_aliases (alias_id, ingredient_id, language, display_text, normalized_key, alias_type, source, status, ambiguous)
      select r.alias_id, r.ingredient_id, r.language, r.display_text, public.food_key(r.display_text), r.alias_type, r.source, coalesce(r.status, 'seed'), coalesce(r.ambiguous, false)
        from jsonb_to_recordset(p_rows) r (alias_id text, ingredient_id text, language text, display_text text, alias_type text, source text, status text, ambiguous boolean)
      on conflict (alias_id) do update set display_text = excluded.display_text, normalized_key = excluded.normalized_key, ambiguous = excluded.ambiguous where public.food_ingredient_aliases.edited_by is null;
  elsif p_table = 'ingredient_relationships' then
    insert into public.food_ingredient_relationships (parent_ingredient_id, child_ingredient_id, relation_type, is_equivalence)
      select r.parent_ingredient_id, r.child_ingredient_id, r.relation_type, coalesce(r.is_equivalence, false)
        from jsonb_to_recordset(p_rows) r (parent_ingredient_id text, child_ingredient_id text, relation_type text, is_equivalence boolean) on conflict do nothing;
  elsif p_table = 'ingredient_redirects' then
    insert into public.food_ingredient_redirects (old_ingredient_id, canonical_ingredient_id, reason, migration_policy)
      select r.old_ingredient_id, r.canonical_ingredient_id, r.reason, r.migration_policy from jsonb_to_recordset(p_rows) r (old_ingredient_id text, canonical_ingredient_id text, reason text, migration_policy text)
      on conflict (old_ingredient_id) do update set canonical_ingredient_id = excluded.canonical_ingredient_id, reason = excluded.reason, migration_policy = excluded.migration_policy;
  elsif p_table = 'ingredient_units' then
    insert into public.food_ingredient_units (ingredient_id, unit_id, rank, is_default, conversion_policy)
      select r.ingredient_id, r.unit_id, r.rank, coalesce(r.is_default, false), r.conversion_policy from jsonb_to_recordset(p_rows) r (ingredient_id text, unit_id text, rank int, is_default boolean, conversion_policy text)
      on conflict (ingredient_id, unit_id) do update set rank = excluded.rank, is_default = excluded.is_default, conversion_policy = excluded.conversion_policy;
  elsif p_table = 'companies' then
    insert into public.food_companies (company_id, name_en, status, ownership_status)
      select r.company_id, r.name_en, coalesce(r.status, 'candidate'), coalesce(r.ownership_status, 'unverified') from jsonb_to_recordset(p_rows) r (company_id text, name_en text, status text, ownership_status text)
      on conflict (company_id) do update set name_en = excluded.name_en, updated_at = now() where public.food_companies.edited_by is null;
  elsif p_table = 'brands' then
    insert into public.food_brands (brand_id, name_en, name_ar, company_id_candidate, parent_company_candidate, market, market_status, status, origin)
      select r.brand_id, r.name_en, r.name_ar, r.company_id_candidate, r.parent_company_candidate, coalesce(r.market, 'EG'), coalesce(r.market_status, 'unverified'), coalesce(r.status, 'candidate'), coalesce(r.origin, 'v2_editorial')
        from jsonb_to_recordset(p_rows) r (brand_id text, name_en text, name_ar text, company_id_candidate text, parent_company_candidate text, market text, market_status text, status text, origin text)
      on conflict (brand_id) do update set name_en = excluded.name_en, name_ar = excluded.name_ar, company_id_candidate = excluded.company_id_candidate, updated_at = now() where public.food_brands.edited_by is null;
  elsif p_table = 'brand_aliases' then
    insert into public.food_brand_aliases (brand_id, language, display_text, normalized_key, status)
      select r.brand_id, r.language, r.display_text, public.food_key(r.display_text), coalesce(r.status, 'candidate') from jsonb_to_recordset(p_rows) r (brand_id text, language text, display_text text, status text)
      on conflict (brand_id, language, display_text) do nothing;
  elsif p_table = 'brand_ingredient_candidates' then
    insert into public.food_brand_ingredient_candidates (brand_id, ingredient_id, status, source, display_eligible)
      select r.brand_id, r.ingredient_id, r.status, r.source, false from jsonb_to_recordset(p_rows) r (brand_id text, ingredient_id text, status text, source text)
      on conflict (brand_id, ingredient_id) do nothing;
  else
    raise exception 'unknown table';
  end if;
  get diagnostics v_n = row_count;
  update public.food_master_meta set version = version + 1, updated_at = now() where id = 1;
  perform public.log_admin_action('food_catalogue_imported', 'food_catalogue', p_table, null, jsonb_build_object('rows_sent', jsonb_array_length(p_rows), 'rows_written', v_n));
  return v_n;
end;
$$;

-- Staff: how much is in, so the admin page can show it.
create or replace function public.admin_food_summary()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_staff(array['owner', 'moderator']);
  return jsonb_build_object(
    'version', (select version from public.food_master_meta where id = 1),
    'ingredients', (select count(*) from public.food_ingredients),
    'aliases', (select count(*) from public.food_ingredient_aliases),
    'brands', (select count(*) from public.food_brands),
    'units', (select count(*) from public.food_units),
    'lines_confirmed', (select count(*) from public.recipe_lines where superseded_at is null and match_status in ('user_confirmed', 'admin_confirmed')),
    'lines_pending', (select count(*) from public.recipe_lines where superseded_at is null and match_status = 'pending_review'),
    'lines_legacy', (select count(*) from public.recipe_lines where superseded_at is null and match_status = 'legacy_unmatched'));
end;
$$;

-- Staff, one tap: approve every pending word whose spelling matches exactly ONE ingredient (or brand) and is not marked ambiguous.
-- Nothing fuzzy is applied; typos and words with several possible matches stay in the list for a person to decide.
create or replace function public.admin_food_approve_exact()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ing int; v_brand int;
begin
  perform public.require_staff(array['owner', 'moderator']);
  with one as (
    select a.normalized_key k, min(coalesce(r.canonical_ingredient_id, a.ingredient_id)) id
      from public.food_ingredient_aliases a left join public.food_ingredient_redirects r on r.old_ingredient_id = a.ingredient_id
     where a.status <> 'retired' group by a.normalized_key
    having count(distinct coalesce(r.canonical_ingredient_id, a.ingredient_id)) = 1 and not bool_or(a.ambiguous))
  update public.recipe_lines l set ingredient_id = one.id, match_status = 'admin_confirmed'
    from one where l.superseded_at is null and l.match_status = 'pending_review' and public.food_key(l.original_text) = one.k;
  get diagnostics v_ing = row_count;
  with one as (
    select ba.normalized_key k, min(ba.brand_id) id from public.food_brand_aliases ba join public.food_brands b on b.brand_id = ba.brand_id and b.status <> 'retired'
     group by ba.normalized_key having count(distinct ba.brand_id) = 1)
  update public.recipe_lines l set brand_id = one.id
    from one where l.superseded_at is null and l.brand_id is null and l.brand_text is not null and public.food_key(l.brand_text) = one.k;
  get diagnostics v_brand = row_count;
  update public.food_master_meta set version = version + 1, updated_at = now() where id = 1;
  perform public.log_admin_action('food_exact_matches_approved', 'food_catalogue', 'exact', null, jsonb_build_object('ingredient_lines', v_ing, 'brand_lines', v_brand));
  return jsonb_build_object('ingredient_lines', v_ing, 'brand_lines', v_brand);
end;
$$;

-- 8) New events (what members did, never counted as brand use unless confirmed).
insert into public.app_event_types (name, description) values
  ('ingredient_selected', 'An ingredient was picked from the list while writing a recipe (target = ingredient id; props.ms = time to add)'),
  ('ingredient_search_miss', 'A search found nothing and the typed words were kept as a pending line (props.q = what was typed)'),
  ('ingredient_removed', 'An ingredient line was removed while writing a recipe'),
  ('brand_selected', 'A brand was chosen for an ingredient (target = brand id when it is from the list; a typed brand is not counted as a brand)')
on conflict do nothing;

-- 9) Staff execute rights.
revoke execute on function public.food_index(int), public.admin_food_review(),
  public.admin_food_resolve(text, text, text, text, text, text, text, text), public.admin_food_import(text, jsonb), public.admin_food_summary(), public.admin_food_approve_exact(),
  public.recipe_lines_write(uuid, jsonb) from public, anon;
grant execute on function public.food_index(int), public.admin_food_review(),
  public.admin_food_resolve(text, text, text, text, text, text, text, text), public.admin_food_import(text, jsonb), public.admin_food_summary(), public.admin_food_approve_exact() to authenticated;
revoke execute on function public.recipe_lines_write(uuid, jsonb), public.recipe_lines_sync(), public.food_master_audit() from authenticated;

-- 10) The switch (OFF): the new ingredient search in the recipe screen. Off means exactly today's screen.

alter table public.app_controls drop constraint app_controls_key_check;
alter table public.app_controls add constraint app_controls_key_check check (key in
  ('ordering_enabled', 'posting_enabled', 'maintenance', 'maintenance_message', 'min_app_version', 'menu_enabled', 'menu_message',
   'pay_through_app', 'app_instapay', 'app_instapay_link', 'menu_mode', 'ingredient_search'));
insert into public.app_controls (key, value) values ('ingredient_search', 'false'::jsonb) on conflict (key) do nothing;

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
    'pay_through_app', public.pay_through_app_on(),
    'ingredient_search', public.control_on('ingredient_search'));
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
  elsif p_key = 'ingredient_search' then
    perform public.require_staff(array['owner']);
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'on or off only'; end if;
    if p_value = 'true'::jsonb and (select count(*) from public.food_ingredients) < 100 then raise exception 'load the ingredient catalogue first'; end if;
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
