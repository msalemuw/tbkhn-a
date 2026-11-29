import { useCallback, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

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
};

export type Standing = { community_id: string; community_name: string; rank: number; score: number; likes: number; posts: number };

/** The competition to show (running, else next, else the last one that ended in the past 14 days), or null. */
export async function fetchCompetition(): Promise<Competition | null> {
  const { data, error } = await supabase.rpc('current_competition');
  if (error || !data) return null;
  return data as Competition;
}

export async function fetchStandings(id: string): Promise<Standing[]> {
  const { data, error } = await supabase.rpc('competition_standings', { p_id: id });
  if (error) throw error;
  return (data ?? []) as Standing[];
}

/** Loads the competition and its table; refreshes every 30 seconds while mounted and on demand. */
export function useCompetition() {
  const [comp, setComp] = useState<Competition | null | undefined>(undefined);
  const [rows, setRows] = useState<Standing[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetchCompetition()
      .then(async (c) => {
        const r = c && c.state !== 'upcoming' ? await fetchStandings(c.id) : [];
        if (!live) return;
        setComp(c);
        setRows(r);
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
  return { comp, rows, refreshing, refresh };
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
