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
  | 'error';

type Detail = { screen?: string; type?: string; id?: string; value?: string; ms?: number; props?: Record<string, string | number | boolean | null> };
type Queued = Detail & { event: EventName; at: number; session: string; platform: string; version: string };

const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const platform = Platform.OS;
const version = Constants.expoConfig?.version ?? '';

let queue: Queued[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let pausedUntil = 0;
let screen = '';

/** The screen being looked at, so every event (and the moment the app is left) knows where it happened. */
export const setCurrentScreen = (s: string) => {
  screen = s;
};
export const currentScreen = () => screen;

export function track(event: EventName, d: Detail = {}) {
  if (!supabaseConfigured) return;
  queue.push({ event, at: Date.now(), session, platform, version, screen: d.screen ?? screen, ...d });
  if (queue.length > 200) queue = queue.slice(-200);
  if (queue.length >= 20) void flushEvents();
  else if (!timer) timer = setTimeout(() => void flushEvents(), 8000);
}

export async function flushEvents() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!queue.length || Date.now() < pausedUntil) return;
  const batch = queue.splice(0, 50);
  try {
    const { error } = await supabase.rpc('log_events', { p_events: batch });
    // If the database is not ready (or not signed in), stop trying for a while instead of hammering it.
    if (error) pausedUntil = Date.now() + 10 * 60 * 1000;
  } catch {
    pausedUntil = Date.now() + 10 * 60 * 1000;
  }
  if (queue.length) timer = setTimeout(() => void flushEvents(), 2000);
}
