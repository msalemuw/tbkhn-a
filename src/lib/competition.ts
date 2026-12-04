import { useCallback, useEffect, useState } from 'react';

import { router } from 'expo-router';

import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export type Banner = { id: string; kind: 'sponsor' | 'announcement'; title: string; body: string; link_url: string | null; image_path: string | null };

export type Competition = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  state: 'upcoming' | 'running' | 'ended';
  score_mode: 'total' | 'best_post';
  all_communities: boolean;
  likes: number;
  communities_scoring: number;
  banners: Banner[];
};

export type CompetitionRules = {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  results_at: string | null;
  organizer: string | null;
  min_age: number | null;
  contact: string | null;
  prize: string | null;
  rules_en: string | null;
  rules_ar: string | null;
};

/** The official rules of one competition (written in the admin page). */
export async function fetchCompetitionRules(id: string): Promise<CompetitionRules | null> {
  const { data, error } = await supabase.rpc('competition_rules', { p_id: id });
  if (error || !data) return null;
  return data as CompetitionRules;
}

export type MemberRow = { user_id: string; username: string | null; display_name: string | null; avatar_path: string | null; rank: number; score: number; post_id?: string | null };
export type TopMember = MemberRow & { community_id: string; community_name: string };
export type CommunityTop = { community_id: string; community_name: string; rank: number | null; score: number; top: MemberRow[] };

/**
 * Opens the post that wins for a ranked member as a full-screen pager (like reels): that post first, then the winning
 * posts of the others in the same list, in rank order, so people swipe up to see 2nd, 3rd and so on.
 * Without a post id it falls back to the member's profile.
 */
export function openWinningPost(m: { user_id: string; post_id?: string | null }, all: { post_id?: string | null }[] = []) {
  if (!m.post_id) return router.push({ pathname: '/cook/[id]', params: { id: m.user_id } });
  const ids = [...new Set(all.map((x) => x.post_id).filter((x): x is string => !!x))];
  if (!ids.includes(m.post_id)) ids.unshift(m.post_id);
  router.push({ pathname: '/post/[id]', params: { id: m.post_id, by: 'ids', ids: ids.join(',') } });
}

/** Opens the winning posts of a competition's Top 3 as one swipe that runs to the last person with likes (the list shows only 3). */
export async function openCompetitionRanking(m: { user_id: string; post_id?: string | null }, compId: string, fallback: { post_id?: string | null }[] = []) {
  const everyone = await fetchTopMembers(compId, 200).catch(() => fallback as TopMember[]);
  openWinningPost(m, everyone.length ? everyone : fallback);
}

/** A ranked member as the Person the avatar and name helpers expect. */
export const asPerson = (m: MemberRow) => ({ id: m.user_id, username: m.username, display_name: m.display_name, avatar_path: m.avatar_path });

export type CompetitionListItem = { id: string; name: string; starts_at: string; ends_at: string; state: 'upcoming' | 'running' | 'ended'; winner: string | null };

/** The member who won an ended competition, with the post that won it. */
export type TitleHolder = { competition_id: string; competition_name: string; ends_at: string; user_id: string; username: string | null; display_name: string | null; avatar_path: string | null; community_name: string; score: number; post_id: string | null };

export type Standing = { community_id: string; community_name: string; rank: number; score: number; likes: number; posts: number };

/** The competition to show (running, else next, else the last one that ended in the past 14 days), or null. */
export async function fetchCompetition(): Promise<Competition | null> {
  const { data, error } = await supabase.rpc('current_competition');
  if (error || !data) return null;
  return data as Competition;
}

/** Every competition that was not cancelled (newest first), for the Upcoming and Old lists. */
export async function fetchCompetitionList(): Promise<CompetitionListItem[]> {
  const { data, error } = await supabase.rpc('competition_list');
  if (error) throw error;
  return (data ?? []) as CompetitionListItem[];
}

export async function fetchStandings(id: string): Promise<Standing[]> {
  const { data, error } = await supabase.rpc('competition_standings', { p_id: id });
  if (error) throw error;
  return (data ?? []) as Standing[];
}

export async function fetchTopMembers(id: string, limit = 3): Promise<TopMember[]> {
  const { data, error } = await supabase.rpc('competition_top_members', { p_id: id, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as TopMember[];
}

/** The top members of the whole app, all time (not a competition), best first: only 3 are listed, the rest are what people swipe through after tapping. Their area is shown where a community name would be. */
export async function fetchAppTop(): Promise<TopMember[]> {
  const { data, error } = await supabase.rpc('app_top_members', { p_limit: 30 });
  if (error) throw error;
  return ((data ?? []) as (MemberRow & { area: string | null })[]).map((m) => ({ ...m, community_id: '', community_name: m.area ?? '' }));
}

/** Who won each ended competition (newest first), for the swipeable Title holders strip. */
export async function fetchTitleHolders(): Promise<TitleHolder[]> {
  const { data, error } = await supabase.rpc('competition_title_holders');
  if (error) throw error;
  return (data ?? []) as TitleHolder[];
}

/** Rankings per community: every taking-part community with its top 3 members, searchable by name and paged. */
export async function fetchCommunityTops(id: string, query: string, offset: number): Promise<CommunityTop[]> {
  const { data, error } = await supabase.rpc('competition_community_tops', { p_id: id, p_query: query.trim() || null, p_limit: 20, p_offset: offset });
  if (error) throw error;
  return (data ?? []) as CommunityTop[];
}

/** Loads the competition and its table; refreshes every 30 seconds while mounted and on demand. */
export function useCompetition() {
  const [comp, setComp] = useState<Competition | null | undefined>(undefined);
  const [rows, setRows] = useState<Standing[]>([]);
  const [members, setMembers] = useState<TopMember[]>([]);
  const [list, setList] = useState<CompetitionListItem[]>([]);
  const [holders, setHolders] = useState<TitleHolder[]>([]);
  const [appTop, setAppTop] = useState<TopMember[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetchCompetition()
      .then(async (c) => {
        const started = !!c && c.state !== 'upcoming';
        const [r, m, l, h] = await Promise.all([started ? fetchStandings(c.id) : [], started ? fetchTopMembers(c.id) : [], fetchCompetitionList().catch(() => [] as CompetitionListItem[]), fetchTitleHolders().catch(() => [] as TitleHolder[])]);
        // While no competition is running, the Top 3 is the whole app's, not a competition's.
        const top = !c || c.state === 'upcoming' ? await fetchAppTop().catch(() => [] as TopMember[]) : [];
        if (!live) return;
        setComp(c);
        setRows(r);
        setMembers(m);
        setList(l);
        setHolders(h);
        setAppTop(top);
      })
      .catch(() => live && setComp((prev) => (prev === undefined ? null : prev)));
    return () => { live = false; };
  }, [tick]);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  const refresh = useCallback(() => {
    setRefreshing(true);
    setTick((n) => n + 1);
    setTimeout(() => setRefreshing(false), 800);
  }, []);
  return { comp, rows, members, list, holders, appTop, refreshing, refresh };
}

/** Time left (or until start) as "3d 4h", "5h 20m" or "12m", computed from the server's dates. */
export function timeLeft(targetIso: string, now: number = Date.now()): string {
  const mins = Math.max(0, Math.floor((new Date(targetIso).getTime() - now) / 60000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Whole days left until the end, as the number shown under "days left" (at least 1 while it is still running). */
export function daysLeft(endIso: string, now: number = Date.now()): number {
  return Math.max(1, Math.ceil((new Date(endIso).getTime() - now) / 86400000));
}

/** A competition's length as "28 days" (or hours when under a day), computed from its dates. */
export function durationText(startIso: string, endIso: string): string {
  const hours = Math.max(1, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 3600000));
  if (hours >= 24) {
    const days = Math.round(hours / 24);
    return days === 1 ? t('1 day') : t('{n} days', { n: days });
  }
  return t('{n} hours', { n: hours });
}
