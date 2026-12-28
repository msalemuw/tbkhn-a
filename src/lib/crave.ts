import { supabase } from '@/lib/supabase';
import { track } from '@/lib/track';

// Crave: a member's own 1 to 5 rating of a dish post (supabase/migrations/0109_crave.sql). Null = not rated; a zero is never stored.
// What the member sees right now, kept while the cards in the feed are recycled or the list reloads. The database stays the truth.
const known = new Map<string, number | null>();
const listeners = new Set<() => void>();

// Keyed by member too, so a second account on the same phone never sees the first one's ratings.
export function craveNow(me: string | null, postId: string, fromFeed: number | null): number | null {
  const k = `${me}:${postId}`;
  return known.has(k) ? (known.get(k) ?? null) : fromFeed;
}

export function subscribeCrave(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The member's own ratings for these posts. Read apart, so a database without the table yet never hides the feed. */
export async function fetchMyCrave(me: string | null, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!me || !ids.length) return out;
  const { data, error } = await supabase.from('post_crave').select('post_id, rating').eq('user_id', me).in('post_id', ids);
  if (error) return out;
  for (const r of (data ?? []) as { post_id: string; rating: number }[]) out.set(r.post_id, r.rating);
  return out;
}

// The latest choice wins when a member changes their mind quickly: each save carries a number, and only the newest may finish.
const latest = new Map<string, number>();
let counter = 0;

/** Saves (1 to 5) or removes (null) the rating. Resolves true when saved. The caller shows its own state until then. */
export async function setCrave(me: string, postId: string, rating: number | null, before: number | null): Promise<boolean> {
  const mine = ++counter;
  latest.set(postId, mine);
  try {
    const q =
      rating == null
        ? supabase.from('post_crave').delete().eq('post_id', postId).eq('user_id', me)
        : supabase.from('post_crave').upsert({ post_id: postId, user_id: me, rating }, { onConflict: 'post_id,user_id' });
    const { error } = await q;
    if (error) throw error;
    if (latest.get(postId) === mine) {
      known.set(`${me}:${postId}`, rating);
      listeners.forEach((f) => f());
    }
    if (rating == null) track('crave_rating_removed', { type: 'post', id: postId });
    else track(before == null ? 'crave_rating_submitted' : 'crave_rating_updated', { type: 'post', id: postId, value: String(rating) });
    return true;
  } catch {
    track('crave_rating_failed', { type: 'post', id: postId, value: rating == null ? 'remove' : String(rating) });
    return false;
  }
}

const seen = new Set<string>();

/** How everyone voted, as a count per level 1 to 5 (0114_crave_results.sql). Null until the member has voted, or if it cannot be read. */
export async function fetchCraveResults(postId: string): Promise<number[] | null> {
  const { data, error } = await supabase.rpc('crave_results', { p_post: postId });
  const rows = (data ?? []) as { rating: number; votes: number }[];
  if (error || !rows.length) return null;
  const counts = [0, 0, 0, 0, 0];
  for (const r of rows) counts[r.rating - 1] = r.votes;
  if (!seen.has(postId)) {
    seen.add(postId);
    track('crave_results_seen', { type: 'post', id: postId });
  }
  return counts;
}

export function craveSwipe(postId: string, started: boolean) {
  track(started ? 'crave_swipe_started' : 'crave_swipe_cancelled', { type: 'post', id: postId });
}
