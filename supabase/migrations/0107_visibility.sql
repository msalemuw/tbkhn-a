-- Visibility build (founder, 2026-12-18: "we are the data company that should know everything").
-- 1) Link opens: who opened a shared link, where it came from (the sharer's username as ref) and on what kind of phone.
-- 2) Alert and permission events, and the reason for leaving, ride on app_events (new event names only).
-- 3) One private row per member for device, OS, app version, language and first seen date.
-- Nothing here holds names, emails, phone numbers or coordinates.

insert into public.app_event_types (name, description) values
  ('link_open', 'A shared link was opened inside the app (type + id; props.ref = the username of the member who shared it)'),
  ('push_received', 'A phone alert arrived while the app was open (props.kind = the alert type)'),
  ('push_open', 'A phone alert was tapped (props.kind = the alert type)'),
  ('permission', 'The member answered a system permission question (value = notifications or location, props.result = granted or denied)'),
  ('delete_reason', 'Why a member deleted their account (value = the reason picked); kept without the member after deletion')
on conflict do nothing;

-- Opens of a shared link on the website, before anyone signs in. Like signup_events: anyone may add a row, nobody may read it from the app.
create table if not exists public.link_opens (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text check (kind in ('post', 'cook', 'community')),
  target_id text check (char_length(target_id) <= 60),
  ref text check (char_length(ref) <= 20),
  utm_source text check (char_length(utm_source) <= 60),
  utm_medium text check (char_length(utm_medium) <= 60),
  platform text check (platform in ('ios', 'android', 'desktop')),
  in_app_browser text check (in_app_browser in ('instagram', 'facebook', 'whatsapp')),
  locale text check (char_length(locale) <= 20)
);
create index if not exists link_opens_recent on public.link_opens (created_at desc);
create index if not exists link_opens_ref on public.link_opens (ref, created_at desc) where ref is not null;
alter table public.link_opens enable row level security;
revoke all on public.link_opens from anon, authenticated;
grant insert on public.link_opens to anon, authenticated;
drop policy if exists "log link opens" on public.link_opens;
create policy "log link opens" on public.link_opens for insert to anon, authenticated with check (true);

-- Device, OS, app version, language and first seen date, one private row per member (staff read it through the data tools, members cannot).
create table if not exists public.member_devices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  platform text check (platform in ('ios', 'android', 'web')),
  device_model text check (char_length(device_model) <= 60),
  os_version text check (char_length(os_version) <= 30),
  app_version text check (char_length(app_version) <= 20),
  language text check (language in ('en', 'ar')),
  locale text check (char_length(locale) <= 20),
  time_zone text check (char_length(time_zone) <= 60),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.member_devices enable row level security;
revoke all on public.member_devices from anon, authenticated;

create or replace function public.report_device(p_platform text, p_model text, p_os text, p_app text, p_lang text, p_locale text, p_tz text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.member_devices (user_id, platform, device_model, os_version, app_version, language, locale, time_zone)
  values (auth.uid(),
          case when p_platform in ('ios', 'android', 'web') then p_platform end,
          left(p_model, 60), left(p_os, 30), left(p_app, 20),
          case when p_lang in ('en', 'ar') then p_lang end,
          left(p_locale, 20), left(p_tz, 60))
  on conflict (user_id) do update set
    platform = excluded.platform, device_model = excluded.device_model, os_version = excluded.os_version,
    app_version = excluded.app_version, language = excluded.language, locale = excluded.locale,
    time_zone = excluded.time_zone, last_seen_at = now();
exception when others then
  return;
end;
$$;
revoke all on function public.report_device(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.report_device(text, text, text, text, text, text, text) to authenticated;
