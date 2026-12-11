import { lang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

// "What do you love to eat?" picker data (supabase 0101). A fixed list so every answer groups the same way.

export type Taste = { key: string; label: string; emoji: string };

/** The most foods a member can pick, so the answer stays meaningful. */
export const MAX_TASTES = 12;
/** How many make the picker count as done (fewer is allowed, it only changes the button). */
export const MIN_TASTES = 3;

export async function fetchTastes(): Promise<Taste[]> {
  const { data, error } = await supabase.from('food_tastes').select('key, label_en, label_ar, emoji').order('sort');
  if (error) throw error;
  return (data ?? []).map((t) => ({ key: t.key as string, label: (lang === 'ar' ? t.label_ar : t.label_en) as string, emoji: t.emoji as string }));
}

export async function fetchMyTastes(me: string): Promise<string[]> {
  const { data, error } = await supabase.from('member_tastes').select('taste_key').eq('user_id', me);
  if (error) throw error;
  return (data ?? []).map((r) => r.taste_key as string);
}

/** Saves the picks (adds new ones, removes the ones taken off) and marks the picker as seen. An empty list means skipped. */
export async function saveTastes(me: string, picks: string[], before: string[]): Promise<void> {
  const add = picks.filter((k) => !before.includes(k));
  const drop = before.filter((k) => !picks.includes(k));
  if (add.length) {
    const { error } = await supabase.from('member_tastes').insert(add.map((k) => ({ user_id: me, taste_key: k })));
    if (error) throw error;
  }
  if (drop.length) {
    const { error } = await supabase.from('member_tastes').delete().eq('user_id', me).in('taste_key', drop);
    if (error) throw error;
  }
  const { error } = await supabase.from('profiles').update({ tastes_done_at: new Date().toISOString() }).eq('id', me);
  if (error) throw error;
}
