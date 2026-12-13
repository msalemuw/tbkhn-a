import { supabase } from '@/lib/supabase';

// Automated rankings, top 3 per community (see 0009_rankings.sql): likes on signature dishes.
// (The older 'service' ranking, rating x picked-up orders, stays in the database but is not shown: nothing is sold.)
export type RankKind = 'likes';

export type Badge = { kind: RankKind; rank: number; communityId: string; community: string; size?: number; /** True for an area (a place); a place rank outranks a rank in a work, club or school group. */ area?: boolean };

export type TopCook = {
  community_id: string;
  community_name: string;
  cook_id: string;
  rank: number;
  score: number;
  orders: number;
  rating: number | null;
  likes: number;
};

async function ranking(kind: RankKind, communityIds: string[]): Promise<TopCook[]> {
  if (!communityIds.length) return [];
  const { data, error } = await supabase.rpc('community_ranking', { p_kind: kind, p_communities: communityIds });
  if (error) throw error;
  return ((data ?? []) as TopCook[]).map((r) => ({ ...r, score: Number(r.score), rating: r.rating == null ? null : Number(r.rating) }));
}

/** The top 3 of one community. */
export async function fetchTop(communityId: string): Promise<{ likes: TopCook[] }> {
  return { likes: await ranking('likes', [communityId]) };
}

/** For each cook, their best rank across the communities they belong to (only ranks 1 to 3 exist). */
export async function fetchBadges(cookIds: string[], allBest = false): Promise<Map<string, Badge[]>> {
  const out = new Map<string, Badge[]>();
  const ids = [...new Set(cookIds)];
  if (!ids.length) return out;
  const { data, error } = await supabase.from('community_members').select('community_id').in('user_id', ids);
  if (error) throw error;
  const communities = [...new Set((data ?? []).map((r) => r.community_id as string))];
  // Biggest communities (usually areas) come first: members per community, from 0071_community_sizes.sql (empty if not there: name order).
  const [likes, sizeRes, kindRes] = await Promise.all([ranking('likes', communities), supabase.rpc('community_sizes'), supabase.from('communities').select('id, kind').in('id', communities)]);
  const areas = new Set(((kindRes.error ? [] : kindRes.data ?? []) as { id: string; kind: string }[]).filter((c) => c.kind === 'area').map((c) => c.id));
  const sizes = new Map(((sizeRes.error ? [] : sizeRes.data ?? []) as { community_id: string; members: number | string }[]).map((r) => [r.community_id, Number(r.members)]));
  const want = new Set(ids);
  const best = new Map<string, Badge[]>();
  for (const [kind, rows] of [['likes', likes]] as const) {
    for (const r of rows) {
      if (!want.has(r.cook_id)) continue;
      const key = `${r.cook_id}:${kind}`;
      const badge: Badge = { kind, rank: r.rank, communityId: r.community_id, community: r.community_name, size: sizes.get(r.community_id) ?? 0, area: areas.has(r.community_id) };
      // A top 3 place in an area (where people live) comes before a rank in a work, club or school group, whatever the number.
      const weight = (b: Badge) => (b.area ? 0 : 10) + b.rank;
      const cur = best.get(key);
      if (!cur || weight(badge) < weight(cur[0])) best.set(key, [badge]);
      else if (weight(badge) === weight(cur[0])) cur.push(badge); // same standing in another community
    }
  }
  for (const [key, list] of best) {
    const id = key.split(':')[0];
    list.sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || a.community.localeCompare(b.community));
    out.set(id, [...(out.get(id) ?? []), ...(allBest ? list : list.slice(0, 1))]);
  }
  return out;
}

export type MyRank = {
  community_id: string;
  community_name: string;
  kind: string;
  service_rank: number | null;
  service_total: number;
  likes_rank: number | null;
  likes_total: number;
  orders: number;
  rating: number | null;
  likes: number;
  /** How many members the community has (needs migration 0087; absent on older servers). */
  members?: number;
};

/** Your place in every community you belong to, for both rankings (null rank = not ranked yet). Needs migration 0070. */
export async function fetchMyRanks(): Promise<MyRank[]> {
  const { data, error } = await supabase.rpc('my_community_ranks');
  if (error) throw error;
  return ((data ?? []) as MyRank[]).map((r) => ({ ...r, rating: r.rating == null ? null : Number(r.rating) }));
}
