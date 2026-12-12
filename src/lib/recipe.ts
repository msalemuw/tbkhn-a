import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

/** An optional recipe on a post (0074_post_recipe.sql). Stored as JSON on the post; empty lines are dropped. */
export type Recipe = {
  servings: string;
  minutes: string;
  ingredients: string[];
  /** The brand the cook uses for each ingredient (same order as `ingredients`; '' = none). Optional, so older recipes have none. */
  brands: string[];
  /** A section title that starts at this ingredient ("For the sauce") and runs until the next one; '' = none. Same order as `ingredients`; optional, so older recipes have none. */
  groups: string[];
  steps: string[];
  /** Ingredient search (0095_food_master.sql). Optional lists in the same order as `ingredients`; all '' when nothing was picked. Only written while staff have the search switched on. */
  ingredient_ids?: string[];
  quantities?: string[];
  unit_ids?: string[];
  brand_ids?: string[];
};

/** The lists that line up with `ingredients` by position. */
export const PARALLEL = ['brands', 'groups', 'ingredient_ids', 'quantities', 'unit_ids', 'brand_ids'] as const;
export type ParallelKey = (typeof PARALLEL)[number];

/** One list of the recipe, padded or cut to exactly one entry per ingredient. */
export const aligned = (r: Recipe, key: ParallelKey): string[] => r.ingredients.map((_, i) => r[key]?.[i] ?? '');

export const emptyRecipe = (): Recipe => ({ servings: '', minutes: '', ingredients: [''], brands: [''], groups: [''], steps: [''] });

/**
 * A recipe saved before section titles without a colon were understood has them as plain ingredient rows ("Noodles and vegetables", "Stir-fry sauce").
 * A row with 2 to 6 words, no amount, no unit, no matched ingredient and no brand, right above a row that has an amount, becomes the section title of that next row.
 * Only recipes written with amounts (the ingredient search lists) are touched.
 */
export function fixSections(r: Recipe): Recipe {
  if (!r.quantities) return r;
  const n = r.ingredients.length;
  const get = (key: ParallelKey, i: number) => (r[key]?.[i] ?? '').trim();
  const drop = new Set<number>();
  const title = new Map<number, string>();
  for (let i = 0; i < n - 1; i++) {
    const t = r.ingredients[i].trim();
    const words = t.split(/\s+/).filter(Boolean).length;
    if (words < 2 || words > 6 || t.length > 50) continue;
    if (get('quantities', i) || get('unit_ids', i) || get('brands', i) || get('brand_ids', i) || get('groups', i)) continue;
    // A title can share its name with a real ingredient ("Stir-fry sauce"), so a matched row still counts when 2+ rows with amounts follow it.
    let j = i + 1;
    while (j < n && !r.ingredients[j].trim()) j++;
    if (j >= n || !get('quantities', j) || get('groups', j)) continue;
    let follow = 0;
    for (let k = j; k < n; k++) {
      if (!r.ingredients[k].trim()) continue;
      if (!get('quantities', k)) break;
      follow += 1;
    }
    if (get('ingredient_ids', i) && follow < 2) continue;
    drop.add(i);
    title.set(j, t.replace(/[:：]\s*$/, ''));
  }
  if (!drop.size) return r;
  const out: Recipe = { ...r, ingredients: [], brands: [], groups: [] };
  for (const k of PARALLEL) if (k !== 'brands' && k !== 'groups' && r[k]) out[k] = [];
  for (let i = 0; i < n; i++) {
    if (drop.has(i)) continue;
    out.ingredients.push(r.ingredients[i]);
    for (const k of PARALLEL) {
      const v = k === 'groups' && title.has(i) ? title.get(i)! : r[k]?.[i] ?? '';
      (out[k] as string[] | undefined)?.push(v);
    }
  }
  return out;
}

/** Trim everything; a recipe with no ingredients and no steps is no recipe (null). */
export function cleanRecipe(input: Recipe | null | undefined): Recipe | null {
  if (!input) return null;
  const r = fixSections(input);
  // Every ingredient keeps its own brand, section, ingredient id, amount and unit when blank lines are dropped.
  // A section title belongs to the next ingredient that is kept, so a blank first line never loses it.
  let carry = '';
  const kept: { text: string; vals: Record<ParallelKey, string> }[] = [];
  r.ingredients.forEach((s, i) => {
    const g = (r.groups[i] ?? '').trim();
    if (g) carry = g;
    if (!s.trim()) return;
    const vals = {} as Record<ParallelKey, string>;
    for (const k of PARALLEL) vals[k] = (r[k]?.[i] ?? '').trim();
    vals.groups = carry;
    kept.push({ text: s.trim(), vals });
    carry = '';
  });
  const steps = r.steps.map((s) => s.trim()).filter(Boolean);
  if (!kept.length && !steps.length) return null;
  const out: Recipe = {
    servings: r.servings.trim(),
    minutes: r.minutes.trim(),
    ingredients: kept.map((k) => k.text),
    brands: kept.map((k) => k.vals.brands),
    groups: kept.map((k) => k.vals.groups),
    steps,
  };
  // The ingredient-search lists exist only when the search was used for this recipe, so with the switch off nothing changes in what is saved.
  if (r.ingredient_ids) {
    out.ingredient_ids = kept.map((k) => k.vals.ingredient_ids);
    out.quantities = kept.map((k) => (k.vals.unit_ids === 'u_to_taste' || k.vals.unit_ids === 'u_as_needed' ? '' : k.vals.quantities));
    out.unit_ids = kept.map((k) => k.vals.unit_ids);
    out.brand_ids = kept.map((k) => (k.vals.brands ? k.vals.brand_ids : ''));
  }
  return out;
}

/** Reads what the database returned; anything unexpected is no recipe. */
export function parseRecipe(v: unknown): Recipe | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
  // These lists line up with the ingredients by position, so a bad entry becomes '' instead of being dropped.
  const slots = (x: unknown) => (Array.isArray(x) ? x.map((b) => (typeof b === 'string' ? b : '')) : []);
  const r: Recipe = {
    servings: typeof o.servings === 'string' ? o.servings : '',
    minutes: typeof o.minutes === 'string' ? o.minutes : '',
    ingredients: list(o.ingredients),
    brands: slots(o.brands),
    groups: slots(o.groups),
    steps: list(o.steps),
  };
  if (Array.isArray(o.ingredient_ids)) {
    r.ingredient_ids = slots(o.ingredient_ids);
    r.quantities = slots(o.quantities);
    r.unit_ids = slots(o.unit_ids);
    r.brand_ids = slots(o.brand_ids);
  }
  return cleanRecipe(r);
}

let brandCache: string[] | null = null;
/** Brands other cooks already typed in recipes, most used first, so "Afia" and "afia" don't become two brands. Best effort: [] on any problem. */
export async function fetchBrandSuggestions(): Promise<string[]> {
  if (brandCache) return brandCache;
  try {
    const { data } = await supabase.from('posts').select('recipe').not('recipe', 'is', null).limit(400);
    const count = new Map<string, { name: string; n: number }>();
    for (const row of data ?? []) {
      const r = parseRecipe((row as { recipe: unknown }).recipe);
      for (const b of r?.brands ?? []) {
        if (!b) continue;
        const k = b.toLowerCase();
        const e = count.get(k);
        if (e) e.n += 1;
        else count.set(k, { name: b, n: 1 });
      }
    }
    brandCache = [...count.values()].sort((a, b) => b.n - a.n).map((e) => e.name).slice(0, 60);
  } catch {
    brandCache = [];
  }
  return brandCache;
}

/** Suggestions that start with what is typed (all of them when nothing is typed), at most five, never the exact word already typed. */
export const matchBrands = (all: string[], typed: string) => {
  const t = typed.trim().toLowerCase();
  return all.filter((b) => b.toLowerCase().startsWith(t) && b.toLowerCase() !== t).slice(0, 5);
};

// The recipe being written, handed between the post screen and the recipe screen.
let draft: Recipe | null = null;
export const peekRecipeDraft = () => draft;
export const setRecipeDraft = (r: Recipe | null) => {
  draft = r;
};

// True while a saved post draft is being finished: the recipe screen then opens the unfinished recipe at once instead of asking.
let resuming = false;
export const peekRecipeResume = () => resuming;
export const setRecipeResume = (v: boolean) => {
  resuming = v;
};

// The recipe screen as the cook left it, saved on the phone so a lost signal, a closed app or a crash does not lose a long recipe.
// Cleared when the post is published or the cook starts fresh. Kept for a week at most.
const WIP_KEY = 'recipe_wip_v1';
export type RecipeWip = { r: Recipe; note: string; mode: 'write' | 'rows'; at: number };
export const saveRecipeWip = (w: Omit<RecipeWip, 'at'>) => AsyncStorage.setItem(WIP_KEY, JSON.stringify({ ...w, at: Date.now() })).catch(() => {});
export const clearRecipeWip = () => AsyncStorage.removeItem(WIP_KEY).catch(() => {});
export async function loadRecipeWip(): Promise<RecipeWip | null> {
  try {
    const raw = await AsyncStorage.getItem(WIP_KEY);
    if (!raw) return null;
    const w = JSON.parse(raw) as RecipeWip;
    if (!w?.r || !Array.isArray(w.r.ingredients) || !Array.isArray(w.r.steps) || Date.now() - (w.at ?? 0) > 7 * 24 * 3600 * 1000) return null;
    return w;
  } catch {
    return null;
  }
}
/** True when the recipe has any words in it. */
export const recipeHasText = (r: Recipe) => !!(r.servings.trim() || r.minutes.trim() || r.ingredients.some((t) => t.trim()) || r.steps.some((t) => t.trim()));
