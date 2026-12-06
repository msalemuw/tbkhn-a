-- One new event: how many lines of a written-as-a-note ingredient list were matched to the master list, and how many stayed as typed.
-- Counts only (props: lines, matched, typed, brand_matched, brand_typed, units). The words themselves are saved with the recipe, not in the event.
insert into public.app_event_types (name, description) values
  ('recipe_note_parsed', 'A recipe written as a note was finished (props: lines, matched, typed, brand_matched, brand_typed, units; counts only)')
on conflict do nothing;
