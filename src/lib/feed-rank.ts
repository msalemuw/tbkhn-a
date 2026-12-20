import AsyncStorage from '@react-native-async-storage/async-storage';

import type { FeedPost } from '@/lib/feed';
import { supabase, supabaseConfigured } from '@/lib/supabase';

// Home feed order. Not "newest first with the followed on top": every post gets a score from how close the cook is, whether the
// member follows them or shares a community, how fresh and liked the post is, and whether the member already saw it. A little
// random jitter, fixed per load, reshuffles close calls each time Home loads, so the feed does not repeat itself.
// The weights are first guesses to tune once there is real usage.

const SEEN_KEY = 'tabkheen.seenPosts';
const SEEN_CAP = 400;
const SERVER_CAP = 2000;

// Seen posts come from the server (the same post_view events that feed the data), so a new phone or a reinstall does not start the
// feed over; the phone keeps a copy that works offline and shows a view at once.
export async function loadSeenPosts(): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    const raw = await AsyncStorage.getItem(SEEN_KEY);
    for (const id of raw ? (JSON.parse(raw) as string[]) : []) out.add(id);
  } catch {
    // Nothing saved on this phone.
  }
  if (supabaseConfigured) {
    try {
      const { data } = await supabase.rpc('my_seen_posts', { p_limit: SERVER_CAP });
      for (const r of (data ?? []) as { post_id: string }[]) out.add(r.post_id);
    } catch {
      // Offline: the copy on this phone is enough.
    }
  }
  return out;
}

export async function markPostsSeen(ids: string[]): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SEEN_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    const next = [...list.filter((id) => !ids.includes(id)), ...ids].slice(-SEEN_CAP);
    await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    // Seen marks are a nicety.
  }
}

/** A number in [0, 1) from a post id and the load's seed, so a post keeps its jitter while the list re-renders. */
function jitter(id: string, seed: number): number {
  let h = seed | 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761);
  h ^= h >>> 15;
  return ((h >>> 0) % 10000) / 10000;
}

export type RankContext = {
  /** Metres from the member to a post's cook, or Infinity when unknown. */
  distance: (p: FeedPost) => number;
  useDistance: boolean;
  following: Set<string>;
  /** True when the post, or its cook, belongs to a community the member watches. */
  inCommunity: (p: FeedPost) => boolean;
  /** The food types the member picked on "What do you love to eat?" (a gentle nudge up for posts of those types). */
  tastes?: Set<string>;
  seen: Set<string>;
  seed: number;
  now?: number;
};

/** Bump when the scoring changes, so old and new feeds can be compared in the data. */
export const FEED_VERSION = 1;

type Parts = { near: number; rel: number; fresh: number; liked: number; seen: number; taste: number; mix: number };

function scoreParts(p: FeedPost, c: RankContext): Parts {
  const now = c.now ?? Date.now();
  const km = c.distance(p) / 1000;
  const near = c.useDistance ? (Number.isFinite(km) ? 1 / (1 + km / 2) : 0.15) : 0;
  const rel = (c.following.has(p.author_id) ? 0.5 : 0) + (c.inCommunity(p) ? 0.3 : 0);
  const ageH = Math.max(0, (now - new Date(p.created_at).getTime()) / 3_600_000);
  const fresh = 0.6 * Math.exp(-ageH / 36);
  const liked = 0.15 * (Math.min(p.likes, 20) / 20);
  const seen = c.seen.has(p.id) ? -0.6 : 0;
  const taste = p.taste_key && c.tastes?.has(p.taste_key) ? 0.25 : 0;
  return { near, rel, fresh, liked, seen, taste, mix: (jitter(p.id, c.seed) - 0.5) * 0.5 };
}

export function scorePost(p: FeedPost, c: RankContext): number {
  const x = scoreParts(p, c);
  return x.near + x.rel + x.fresh + x.liked + x.seen + x.taste + x.mix;
}

// What the last ranking gave each post, kept so the attention log can say why a post was where it was.
const lastParts = new Map<string, { sc: number; pt: string }>();
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Score and its parts for a post in the current feed (near|follow+community|fresh|likes|seen|taste|shuffle), for the data log. */
export function feedProps(id: string): { rv: number; sc?: number; pt?: string } {
  const x = lastParts.get(id);
  return { rv: FEED_VERSION, sc: x?.sc, pt: x?.pt };
}

/** Never two posts in a row from the same cook: a cook's next post waits until someone else's has been shown (if only one cook is left, it stays). */
function spreadAuthors(list: FeedPost[]): FeedPost[] {
  const rest = [...list];
  const out: FeedPost[] = [];
  while (rest.length) {
    const last = out.length ? out[out.length - 1].author_id : null;
    const i = rest.findIndex((p) => p.author_id !== last);
    out.push(rest.splice(i === -1 ? 0 : i, 1)[0]);
  }
  return out;
}

/**
 * Posts the member has not seen come first (best score first), then the ones already seen, so opening the app never starts with the same
 * posts again. Inside each group no cook appears twice in a row.
 */
export function rankFeed(list: FeedPost[], c: RankContext): FeedPost[] {
  const now = c.now ?? Date.now();
  lastParts.clear();
  const scored = list
    .map((p) => {
      const x = scoreParts(p, { ...c, now });
      const sc = x.near + x.rel + x.fresh + x.liked + x.seen + x.taste + x.mix;
      lastParts.set(p.id, { sc: r2(sc), pt: [x.near, x.rel, x.fresh, x.liked, x.seen, x.taste, x.mix].map(r2).join('|') });
      return { p, s: sc };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);
  const fresh = scored.filter((p) => !c.seen.has(p.id));
  const old = scored.filter((p) => c.seen.has(p.id));
  return [...spreadAuthors(fresh), ...spreadAuthors(old)];
}
