import { supabase } from '@/lib/supabase';

// A creator's own details (supabase 0111): follower range per platform, niche, past brand work and whether they are OK
// being introduced to brands. Fixed lists so every answer groups the same way; staff see the same labels in admin.

export const CREATOR_PLATFORMS = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'youtube', label: 'YouTube' },
] as const;
export type CreatorPlatform = (typeof CREATOR_PLATFORMS)[number]['key'];

export const FOLLOWER_RANGES = [
  { key: 'under_10k', label: 'Under 10K' },
  { key: '10k_50k', label: '10K to 50K' },
  { key: '50k_100k', label: '50K to 100K' },
  { key: '100k_500k', label: '100K to 500K' },
  { key: '500k_1m', label: '500K to 1M' },
  { key: '1m_plus', label: '1M or more' },
] as const;

export const CREATOR_NICHES = [
  { key: 'egyptian_home', label: 'Egyptian home food' },
  { key: 'baking_desserts', label: 'Baking and desserts' },
  { key: 'healthy', label: 'Healthy' },
  { key: 'family_budget', label: 'Family and budget' },
  { key: 'chef', label: 'Chef' },
  { key: 'lifestyle', label: 'Lifestyle' },
  { key: 'other', label: 'Other' },
] as const;

export const BRAND_WORK_KINDS = [
  { key: 'ambassador', label: 'Brand ambassador' },
  { key: 'paid_post', label: 'Paid post' },
  { key: 'gifted', label: 'Gifted' },
  { key: 'event', label: 'Event' },
  { key: 'other', label: 'Other' },
] as const;

export type ShareWithBrands = 'unknown' | 'yes' | 'no';
export type CreatorBrandWork = { id: string; brand: string; kind: string; year: number | null };
export type CreatorDetails = {
  ranges: Partial<Record<CreatorPlatform, string | null>>;
  niches: string[];
  share_with_brands: ShareWithBrands;
  brands: CreatorBrandWork[];
};

/** null when the member has not said they are a creator. */
export async function fetchMyCreator(): Promise<CreatorDetails | null> {
  const { data, error } = await supabase.rpc('my_creator_details');
  if (error) throw error;
  return (data as CreatorDetails | null) ?? null;
}

export async function saveMyCreator(p: { ranges?: Partial<Record<CreatorPlatform, string | null>>; niches?: string[]; share_with_brands?: ShareWithBrands }): Promise<void> {
  const { error } = await supabase.rpc('save_my_creator_details', { p });
  if (error) throw error;
}

export async function addMyCreatorBrand(brand: string, kind: string, year: number | null, brandId: string | null): Promise<void> {
  const { error } = await supabase.rpc('add_my_creator_brand', { p_brand_text: brand, p_kind: kind, p_year: year, p_brand_id: brandId });
  if (error) throw error;
}

export async function removeMyCreatorBrand(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_my_creator_brand', { p_work_id: id });
  if (error) throw error;
}
