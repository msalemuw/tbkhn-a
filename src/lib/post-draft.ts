import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'react-native';

import type { PickedPhoto } from '@/lib/photo-flow';
import type { Recipe } from '@/lib/recipe';

// An unfinished signature post (photos, caption, recipe, "also share as story"), kept on this phone so it can be finished later.
// Saved a moment after each change, cleared when the post is shared or thrown away, and forgotten after 14 days. One draft at a time.
const KEY = 'post_draft_v1';
const KEEP_MS = 14 * 24 * 3600 * 1000;

export type PostDraft = { photos: PickedPhoto[]; caption: string; recipe: Recipe | null; alsoStory: boolean; tasteKey?: string | null; at: number };

export const draftHasContent = (d: { photos: unknown[]; caption: string; recipe: Recipe | null }) => d.photos.length > 0 || d.caption.trim() !== '' || !!d.recipe;

export const savePostDraft = (d: Omit<PostDraft, 'at'>) =>
  AsyncStorage.setItem(KEY, JSON.stringify({ ...d, photos: d.photos.map((p) => ({ uri: p.uri, mimeType: p.mimeType, focus: p.focus, aspect: p.aspect })), at: Date.now() })).catch(() => {});

export const clearPostDraft = () => AsyncStorage.removeItem(KEY).catch(() => {});

// A phone can clear its temporary files, so each saved photo is checked before it is offered again.
const stillThere = (uri: string) => new Promise<boolean>((done) => Image.getSize(uri, () => done(true), () => done(false)));

/** The saved draft, or null when there is none, it is too old, or nothing in it survived. `lost` counts photos the phone no longer has. */
export async function loadPostDraft(): Promise<(PostDraft & { lost: number }) | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as PostDraft;
    if (!d || !Array.isArray(d.photos) || typeof d.caption !== 'string' || Date.now() - (d.at ?? 0) > KEEP_MS) return null;
    const ok = await Promise.all(d.photos.map((p) => stillThere(p.uri)));
    const photos = d.photos.filter((_, i) => ok[i]);
    const draft = { ...d, photos, recipe: d.recipe ?? null, tasteKey: d.tasteKey ?? null, alsoStory: !!d.alsoStory, lost: d.photos.length - photos.length };
    return draftHasContent(draft) ? draft : null;
  } catch {
    return null;
  }
}
