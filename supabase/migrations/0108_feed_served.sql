-- One event per feed load: which filter, how many posts were ranked (n), how many were new to the member, the score range and the feed version
-- (props.rv). The score and its parts for each post actually looked at ride on the existing impression event (props.sc, props.pt, props.rv),
-- so a later learning feed can be compared with this one. No new table; nothing personal beyond what app_events already holds.
insert into public.app_event_types (name, description) values
  ('feed_served', 'The Home feed was ranked (value = filter, n = posts ranked, props.rv = feed version, props.unseen = new to the member, props.top and props.last = best and worst score)')
on conflict do nothing;
