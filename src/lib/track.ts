import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase, supabaseConfigured } from '@/lib/supabase';

// Click and drop-off tracking (supabase/migrations/0078_app_events.sql). Fire and forget: it never blocks or breaks a screen.
// Events wait in a small queue and go out in one batch. The server adds the member and their area, so no coordinates, names
// or contact details are ever sent from here. Names must match public.app_event_types.

export type EventName =
  | 'app_open'
  | 'app_background'
  | 'screen_view'
  | 'screen_leave'
  | 'post_view'
  | 'post_open'
  | 'like'
  | 'crave_swipe_started'
  | 'crave_swipe_cancelled'
  | 'crave_rating_submitted'
  | 'crave_rating_updated'
  | 'crave_rating_removed'
  | 'crave_rating_failed'
  | 'crave_results_seen'
  | 'unlike'
  | 'save'
  | 'unsave'
  | 'share'
  | 'recipe_open'
  | 'follow'
  | 'unfollow'
  | 'search'
  | 'filter_change'
  | 'order_placed'
  | 'compose_start'
  | 'compose_posted'
  | 'compose_abandon'
  | 'tap'
  | 'banner_view'
  | 'impression'
  | 'click'
  | 'scroll_depth'
  | 'ingredient_selected'
  | 'ingredient_search_miss'
  | 'recipe_note_parsed'
  | 'tastes_saved'
  | 'creator_details_opened'
  | 'creator_details_saved'
  | 'ingredient_removed'
  | 'brand_selected'
  | 'link_open'
  | 'push_received'
  | 'push_open'
  | 'permission'
  | 'delete_reason'
  | 'feed_served'
  | 'error';

/** Where something was shown (the fixed list the database accepts, see supabase/migrations/0092_attention_tracking.sql). */
export type Surface = 'feed' | 'pager' | 'search' | 'profile' | 'story' | 'banner' | 'carousel' | 'community' | 'saved' | 'menu';
type Detail = {
  screen?: string;
  type?: string;
  id?: string;
  value?: string;
  ms?: number;
  /** Where it was shown, its place in the list (0 = first), the slide of a carousel, and how many times this session the member has seen it. */
  surface?: Surface;
  pos?: number;
  slide?: number;
  n?: number;
  props?: Record<string, string | number | boolean | null>;
};
type Queued = Detail & { event: EventName; at: number; session: string; platform: string; version: string; eid: string };

const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const platform = Platform.OS;
const version = Constants.expoConfig?.version ?? '';

let queue: Queued[] = [];
let counter = 0;
const STORE_KEY = 'track_queue_v1';
const MAX_QUEUE = 1000;
let loaded = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let pausedUntil = 0;
let screen = '';

/** The screen being looked at, so every event (and the moment the app is left) knows where it happened. */
export const setCurrentScreen = (s: string) => {
  screen = s;
};
export const currentScreen = () => screen;

// The queue is kept on the phone, so events survive no signal and the app being closed. Each event has its own id: if a batch
// is sent twice (a lost reply), the database keeps only one copy.
function save() {
  AsyncStorage.setItem(STORE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE))).catch(() => {});
}

/** Loads events left over from an earlier run (call once when the app starts). */
export async function restoreEvents() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    const old = raw ? (JSON.parse(raw) as Queued[]) : [];
    if (Array.isArray(old) && old.length) {
      queue = [...old, ...queue].slice(-MAX_QUEUE);
      void flushEvents();
    }
  } catch {
    // Nothing to restore.
  }
}

// A screen or list sometimes reports the same thing twice in the same millisecond (an effect that runs twice). Identical events
// (same event, screen, target and details) in the same millisecond are one event, so the counts stay clean.
let lastAt = 0;
let lastKeys = new Set<string>();

export function track(event: EventName, d: Detail = {}) {
  if (!supabaseConfigured) return;
  const at = Date.now();
  const key = JSON.stringify([event, d.screen ?? screen, d.type, d.id, d.value, d.ms, d.surface, d.pos, d.slide, d.n, d.props]);
  if (at !== lastAt) {
    lastAt = at;
    lastKeys = new Set();
  }
  if (lastKeys.has(key)) return;
  lastKeys.add(key);
  queue.push({ event, at, session, platform, version, screen: d.screen ?? screen, ...d, eid: `${session}-${++counter}` });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  save();
  if (queue.length >= 20) void flushEvents();
  else if (!timer) timer = setTimeout(() => void flushEvents(), 8000);
}

export async function flushEvents() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!queue.length || Date.now() < pausedUntil) return;
  const batch = queue.slice(0, 50);
  try {
    const { error } = await supabase.rpc('log_events', { p_events: batch });
    if (error) {
      // If the database is not ready (or not signed in), keep the events and try again later instead of hammering it.
      pausedUntil = Date.now() + 2 * 60 * 1000;
    } else {
      queue = queue.slice(batch.length);
      save();
    }
  } catch {
    // No signal: the events stay in the queue.
    pausedUntil = Date.now() + 2 * 60 * 1000;
  }
  if (queue.length) timer = setTimeout(() => void flushEvents(), pausedUntil > Date.now() ? pausedUntil - Date.now() : 2000);
}
