# Attention tracking (founder, 2026-12-01: "I am a data company, I need to know everything")

SQL: `supabase/migrations/0092_attention_tracking.sql` (builds on 0078 click tracking). Client: `src/lib/track.ts` (queue) and `src/lib/impressions.ts` (looks).

- **impression**: anything that was on screen. `type` + `id` (post, competition_banner, story, cooking_today, person, community), `ms` (how long, min 200 ms), `surface` (feed, pager, search, profile, story, banner, carousel...), `pos` (place in the list, 0 = first), `slide` (carousel slide), `n` (how many times this member has seen it this session, so repeats are counted).
- **click**: a banner or ad was clicked. **post_open**: a post was opened on its own screen (value = ranking, saved or profile). **scroll_depth**: deepest row reached in a list when it was left. **search**: also from the Search tab (value = words, props = how many results).
- **Campaign**: `campaigns` (name, brand, status) and `competition_banners.campaign_id`. The server adds `campaign_id` to every event about a banner, from the banner itself (never from the phone). Brand and product ids come with the master lists.
- **Reliable**: the queue is kept on the phone (AsyncStorage) and sent when there is signal; every event has an id (`event_uid`) so a batch sent twice is stored once.
- **Privacy**: `campaign_report()` (owner only) returns a row only when at least 5 different members are behind it. No names, contact details or coordinates are ever stored with an event.
- Pausing: looks end when another screen opens over the list, when the app goes to the background, and resume (same count) when back.
- The website has no feed, so it sends no impressions; its sign-up funnel is in `SIGNUP-FUNNEL.md`.
