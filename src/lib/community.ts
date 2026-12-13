import { type Dish, fetchTodaysDishes, type Person } from '@/lib/posts';
import type { FoundCook } from '@/lib/cooks';
import { withoutBlocked } from '@/lib/blocks';
import { supabase } from '@/lib/supabase';

/** Name and photo for a set of members (profiles are readable by everyone). */
export async function fetchCommunityPeople(ids: string[]): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  if (!ids.length) return out;
  const { data, error } = await supabase.from('profiles').select('id, username, display_name, avatar_path').in('id', [...new Set(ids)]);
  if (error) throw error;
  for (const p of data ?? []) out.set(p.id, p);
  return out;
}

export type CommunityInfo = { id: string; name: string; kind: string; governorate: string; area: string | null };
export type CommunityOverview = { info: CommunityInfo; members: number; cookIds: string[]; today: Dish[] };

export const KIND_LABEL: Record<string, string> = { area: 'Area', compound: 'Compound', club: 'Club', sahel: 'Sahel', school: 'School', work: 'Workplace', other: 'Community' };

/** Everything the community page shows: the community, its members, its cooks (members who posted a dish or signature dish) and today's menu. */
export async function fetchCommunityOverview(id: string): Promise<CommunityOverview | null> {
  const [c, members, cookIds, dishes] = await Promise.all([
    supabase.from('communities').select('id, name, kind, governorate, area').eq('id', id).eq('status', 'approved').maybeSingle(),
    supabase.from('community_members').select('user_id', { count: 'exact', head: true }).eq('community_id', id),
    memberCooks(id),
    fetchTodaysDishes(),
  ]);
  if (c.error) throw c.error;
  if (!c.data) return null;
  return { info: c.data, members: members.count ?? 0, cookIds, today: dishes.filter((d) => d.community_ids.includes(id)) };
}

/** The community's cover photo path and whether the caller may change it (creator or admin). Never throws: before the migration it is just no cover and no edit. */
export async function fetchCommunityCover(id: string): Promise<{ path: string | null; logo: string | null; canEdit: boolean }> {
  const [c, can] = await Promise.all([
    supabase.from('communities').select('cover_path, logo_path').eq('id', id).maybeSingle(),
    supabase.rpc('can_edit_community_cover', { p_community: id }),
  ]);
  const row = c.data as { cover_path?: string | null; logo_path?: string | null } | null;
  return { path: row?.cover_path ?? null, logo: row?.logo_path ?? null, canEdit: can.data === true };
}

/** Logo paths for a set of communities. Never throws: before the migration there are simply no logos. */
export async function fetchCommunityLogos(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data } = await supabase.from('communities').select('id, logo_path').in('id', ids);
  for (const r of (data ?? []) as { id: string; logo_path: string | null }[]) if (r.logo_path) out.set(r.id, r.logo_path);
  return out;
}

export async function setCommunityLogo(id: string, path: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_community_logo', { p_community: id, p_path: path ?? '' });
  if (error) throw error;
}

export async function setCommunityCover(id: string, path: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_community_cover', { p_community: id, p_path: path ?? '' });
  if (error) throw error;
}

/**
 * The cooks of a community: its members who have posted a dish or a signature dish. Posts are not tagged with a community
 * (the Share with picker is almost always left on Public), so this goes by membership, never by a tag on the post.
 */
async function memberCooks(communityId: string): Promise<string[]> {
  const { data: members, error } = await supabase.from('community_members').select('user_id').eq('community_id', communityId).limit(1000);
  if (error) throw error;
  const ids = (members ?? []).map((r) => r.user_id as string);
  if (!ids.length) return [];
  const { data, error: pe } = await supabase.from('posts').select('author_id').in('author_id', ids).in('kind', ['cooking_today', 'signature']).limit(2000);
  if (pe) throw pe;
  return [...new Set((data ?? []).map((r) => r.author_id as string))];
}

/** Members (joined) or cooks (members who posted a dish or signature dish) of a community, as people rows. */
export async function fetchCommunityPeopleList(id: string, kind: 'members' | 'cooks'): Promise<FoundCook[]> {
  const ids =
    kind === 'members'
      ? await supabase.from('community_members').select('user_id').eq('community_id', id).limit(1000).then(({ data, error }) => {
          if (error) throw error;
          return (data ?? []).map((r) => r.user_id as string);
        })
      : await memberCooks(id);
  if (!ids.length) return [];
  const { data, error } = await supabase.from('profiles').select('id, username, display_name, avatar_path, area').in('id', ids);
  if (error) throw error;
  const people: FoundCook[] = data ?? [];
  // The cooks list is in order of likes (the same number as "Most liked"). Needs SQL 0105; without it the list keeps its old order.
  if (kind === 'cooks') {
    const { data: likes, error: le } = await supabase.rpc('community_cook_likes', { p_community: id });
    if (!le) {
      const by = new Map(((likes ?? []) as { cook_id: string; likes: number }[]).map((r) => [r.cook_id, Number(r.likes)]));
      for (const p of people) p.likes = by.get(p.id) ?? 0;
    }
  }
  return people;
}

export type CommunityPost = { id: string; author_id: string; caption: string | null; media_path: string | null; created_at: string; likes: number; author: Person };

/** The signature posts of a community's members, most liked first. */
export async function fetchCommunityPostsByLikes(communityId: string): Promise<CommunityPost[]> {
  const { data: members, error } = await supabase.from('community_members').select('user_id').eq('community_id', communityId).limit(1000);
  if (error) throw error;
  const ids = (members ?? []).map((r) => r.user_id as string);
  if (!ids.length) return [];
  const { data, error: pe } = await supabase
    .from('posts')
    .select('id, author_id, caption, media_path, created_at, author:profiles!author_id(id, username, display_name, avatar_path), likes(count)')
    .in('author_id', ids)
    .eq('kind', 'signature')
    .order('created_at', { ascending: false })
    .limit(300);
  if (pe) throw pe;
  type Row = Omit<CommunityPost, 'likes'> & { likes: { count: number }[] };
  const rows = await withoutBlocked((data ?? []) as unknown as Row[], (r) => r.author_id);
  return rows
    .map((r) => ({ ...r, likes: r.likes?.[0]?.count ?? 0 }))
    .sort((a, b) => b.likes - a.likes || Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** How many members each community has, for the communities list. */
export async function fetchMemberCounts(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const { data, error } = await supabase.from('community_members').select('community_id').in('community_id', ids).limit(10000);
  if (error) throw error;
  for (const r of data ?? []) out.set(r.community_id as string, (out.get(r.community_id as string) ?? 0) + 1);
  return out;
}

/** The communities each of these members belongs to, so a feed or menu filter can match a cook by where they live, not only by the audience on one post. */
export async function fetchMemberships(userIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const ids = [...new Set(userIds)];
  if (!ids.length) return out;
  const { data, error } = await supabase.from('community_members').select('user_id, community_id').in('user_id', ids).limit(10000);
  if (error) throw error;
  for (const r of data ?? []) out.set(r.user_id as string, [...(out.get(r.user_id as string) ?? []), r.community_id as string]);
  return out;
}
