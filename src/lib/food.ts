import AsyncStorage from '@react-native-async-storage/async-storage';

import { lang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

// Ingredient and brand lists for the recipe screen (supabase/migrations/0095_food_master.sql).
// The phone keeps one compact copy of the lists, so search is instant and works with a bad signal. Nothing here is required:
// a word that matches nothing is simply kept as typed and published, and staff review it later. Nothing is ever picked for the member.

const ARABIC_FROM = 'أإآٱىةؤئ';
const ARABIC_TO = 'اااايهوي';

/** The search key. Identical to public.food_key in the database (NFKC, lower case, no Arabic marks, unified letters, no punctuation). */
export function foodKey(text: string): string {
  let s = (text ?? '').normalize('NFKC').toLowerCase().replace(/[ً-ٰٟـ]/g, '');
  s = s.replace(/[أإآٱىةؤئ]/g, (c) => ARABIC_TO[ARABIC_FROM.indexOf(c)]);
  s = s.replace(/[!-/:-@[-`{-~ -¿،؛؟‐-‧]/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

/** Typed quantity to a plain decimal string ("٢,٥" becomes "2.5"); anything that is not a number is ''. */
export function cleanQuantity(text: string): string {
  const s = text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[,،٫]/g, '.')
    .trim();
  return /^[0-9]{1,9}(\.[0-9]{1,4})?$/.test(s) ? s : '';
}

type Raw = {
  version: number;
  unchanged?: boolean;
  categories: [string, string, string, number, string | null][];
  units: [string, string, string, string, number | null, string[]][];
  ingredients: [string, string, string, string, string, string | null, number][];
  aliases: [string, string, string, string, boolean][];
  ingredient_units: Record<string, string[]>;
  brands: [string, string, string | null][];
  brand_aliases: [string, string, string][];
};

export type Ingredient = { id: string; en: string; ar: string; cat: string; kind: string; pop: number; key: { en: string; ar: string } };
export type Unit = { id: string; en: string; ar: string; dimension: string; aliases: string[] };
export type Brand = { id: string; en: string; ar: string | null };
export type IngredientHit = { ingredient: Ingredient; rank: number; ambiguous: boolean; fuzzy: boolean; matched: string };
export type FoodIndex = {
  version: number;
  ingredients: Map<string, Ingredient>;
  aliases: { ing: string; lang: string; text: string; key: string; tokens: string[]; amb: boolean }[];
  units: Map<string, Unit>;
  ingredientUnits: Record<string, string[]>;
  brands: Map<string, Brand>;
  brandAliases: { brand: string; text: string; key: string; tokens: string[] }[];
};

const CACHE_KEY = 'food_index_v1';
let memory: FoodIndex | null = null;
let raw: Raw | null = null;
let loading: Promise<FoodIndex | null> | null = null;

function build(r: Raw): FoodIndex {
  const ingredients = new Map<string, Ingredient>();
  for (const [id, en, ar, cat, kind, , pop] of r.ingredients) ingredients.set(id, { id, en, ar, cat, kind, pop, key: { en: foodKey(en), ar: foodKey(ar) } });
  const units = new Map<string, Unit>();
  for (const [id, en, arName, dimension, , aliases] of r.units) units.set(id, { id, en, ar: arName, dimension, aliases: Array.isArray(aliases) ? aliases : [] });
  const brands = new Map<string, Brand>();
  for (const [id, en, arName] of r.brands) brands.set(id, { id, en, ar: arName });
  return {
    version: r.version,
    ingredients,
    aliases: r.aliases
      .filter((a) => ingredients.has(a[0]))
      .map(([ing, l, text, key, amb]) => ({ ing, lang: l, text, key, tokens: key.split(' '), amb })),
    units,
    ingredientUnits: r.ingredient_units ?? {},
    brands,
    brandAliases: r.brand_aliases.filter((b) => brands.has(b[0])).map(([brand, text, key]) => ({ brand, text, key, tokens: key.split(' ') })),
  };
}

/** The lists, from memory, then the copy saved on the phone; null when neither exists yet (the screen then works as plain typing). */
export function loadFoodIndex(): Promise<FoodIndex | null> {
  if (memory) return Promise.resolve(memory);
  if (!loading) {
    loading = (async () => {
      try {
        const saved = await AsyncStorage.getItem(CACHE_KEY);
        if (saved) {
          raw = JSON.parse(saved) as Raw;
          memory = build(raw);
        }
      } catch {
        raw = null;
        memory = null;
      }
      // Fetch a newer copy in the background (or the first copy when none is saved); the screen never waits for it.
      void refreshFoodIndex();
      return memory;
    })();
  }
  return loading;
}

/** Asks the server for the lists; the server answers "unchanged" when the phone already has the latest version. */
export async function refreshFoodIndex(): Promise<FoodIndex | null> {
  try {
    const { data, error } = await supabase.rpc('food_index', { p_since: raw?.version ?? 0 });
    if (error || !data) return memory;
    const next = data as Raw;
    if (next.unchanged) return memory;
    if (!Array.isArray(next.ingredients) || !Array.isArray(next.aliases)) return memory;
    raw = next;
    memory = build(next);
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
    return memory;
  } catch {
    return memory;
  }
}

let flag: { on: boolean; at: number } | null = null;
/** True when staff have switched the new ingredient search on (admin > Food data). Any problem means off: the old screen. */
export async function ingredientSearchOn(): Promise<boolean> {
  if (flag && Date.now() - flag.at < 5 * 60 * 1000) return flag.on;
  try {
    const { data, error } = await supabase.rpc('app_status');
    const on = !error && !!data && (data as { ingredient_search?: boolean }).ingredient_search === true;
    flag = { on, at: Date.now() };
    return on;
  } catch {
    return false;
  }
}

/** The time now in milliseconds (a function, so screens can time an action without reading the clock while drawing). */
export const clock = () => Date.now();

/** The name in the member's language. */
// The food list marks a general ingredient as "Flour (unspecified)"; members only need "Flour". The ID still says which one it is.
export const plainName = (s: string) => s.replace(/\s*\((?:unspecified|غير محدد[ةه]?)\)/gi, '');
export const ingredientName = (i: Ingredient) => plainName(lang === 'ar' ? i.ar || i.en : i.en || i.ar);
export const unitName = (u: Unit) => (lang === 'ar' ? u.ar || u.en : u.en || u.ar);
export const brandName = (b: Brand) => (lang === 'ar' ? b.ar || b.en : b.en);

// One edit away (insert, delete, change, swap two neighbours) for words of 5 to 7 letters, two for 8+; only used to suggest.
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  const prev: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    prev[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) prev[i][j] = j;
      else {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        prev[i][j] = Math.min(prev[i - 1][j] + 1, prev[i][j - 1] + 1, prev[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) prev[i][j] = Math.min(prev[i][j], prev[i - 2][j - 2] + 1);
      }
    }
  }
  return prev[a.length][b.length] <= max;
}

const recentRank = (id: string) => {
  const n = recentIds.indexOf(id);
  return n < 0 ? 999 : n;
};

/**
 * Ingredients for what was typed, best first: an exact name, an exact alternative spelling, starts with, a word that starts with it,
 * then, only if nothing else matched, a close spelling. Popularity only breaks ties after relevance. A spelling that belongs to two
 * ingredients (e.g. عكاوي) returns both and is flagged ambiguous. A close spelling is flagged fuzzy. Nothing is ever chosen for the member.
 */
export function searchIngredients(index: FoodIndex, typed: string, limit = 6): IngredientHit[] {
  const q = foodKey(typed);
  if (q.length < 2) return [];
  const best = new Map<string, IngredientHit>();
  const exactIds = new Set<string>();
  for (const a of index.aliases) if (a.key === q) exactIds.add(a.ing);
  const consider = (id: string, rank: number, fuzzy: boolean, matched: string) => {
    const ing = index.ingredients.get(id);
    if (!ing) return;
    const cur = best.get(id);
    if (!cur || rank < cur.rank) best.set(id, { ingredient: ing, rank, ambiguous: false, fuzzy, matched });
  };
  for (const a of index.aliases) {
    const ing = index.ingredients.get(a.ing);
    if (!ing) continue;
    if (a.key === q) consider(a.ing, a.key === ing.key.en || a.key === ing.key.ar ? 0 : 1, false, a.text);
    else if (a.key.startsWith(q)) consider(a.ing, 2, false, a.text);
    else if (a.tokens.some((t) => t.startsWith(q)) || (q.includes(' ') && a.key.includes(q))) consider(a.ing, 3, false, a.text);
  }
  // A close spelling is only offered when nothing matched at all, and only for longer words (short words are too easy to confuse).
  if (best.size === 0 && q.length >= 5) {
    const max = q.length >= 8 ? 2 : 1;
    for (const a of index.aliases) {
      if (within(q, a.key, max) || a.tokens.some((t) => t.length >= 5 && within(q, t, max))) consider(a.ing, 4, true, a.text);
    }
  }
  const ambiguous = exactIds.size > 1;
  const hits = [...best.values()].sort((x, y) => x.rank - y.rank || recentRank(x.ingredient.id) - recentRank(y.ingredient.id) || y.ingredient.pop - x.ingredient.pop || x.ingredient.en.length - y.ingredient.en.length || x.ingredient.id.localeCompare(y.ingredient.id));
  if (ambiguous) for (const h of hits) if (exactIds.has(h.ingredient.id)) h.ambiguous = true;
  return hits.slice(0, limit);
}

/** Brands for what was typed: names that start with it, then words that start with it. Typed brands are never blocked. */
export function searchBrands(index: FoodIndex, typed: string, limit = 5): Brand[] {
  const q = foodKey(typed);
  const seen = new Map<string, number>();
  for (const a of index.brandAliases) {
    const rank = !q ? 2 : a.key === q ? -1 : a.key.startsWith(q) ? 0 : a.tokens.some((t) => t.startsWith(q)) ? 1 : 9;
    if (rank === 9) continue;
    const cur = seen.get(a.brand);
    if (cur === undefined || rank < cur) seen.set(a.brand, rank);
  }
  return [...seen.entries()]
    .filter(([, r]) => r >= 0)       // an exact match is already typed: nothing to suggest
    .sort((x, y) => x[1] - y[1] || (index.brands.get(x[0])?.en ?? '').localeCompare(index.brands.get(y[0])?.en ?? ''))
    .slice(0, limit)
    .map(([id]) => index.brands.get(id))
    .filter((b): b is Brand => !!b);
}

// The ingredients this cook used most recently (newest first), kept on this phone only. They break ties in search and fill the empty suggestions.
const RECENT_KEY = 'recent_ingredients_v1';
let recentIds: string[] = [];
export async function loadRecentIngredients(): Promise<string[]> {
  try {
    const saved = await AsyncStorage.getItem(RECENT_KEY);
    const list = saved ? (JSON.parse(saved) as unknown) : [];
    if (Array.isArray(list)) recentIds = list.filter((x): x is string => typeof x === 'string').slice(0, 30);
  } catch {
    recentIds = [];
  }
  return recentIds;
}
/** Remember the ingredients of a recipe the cook finished (only ones matched to the list). */
export function rememberIngredients(ids: string[]) {
  const fresh = ids.filter(Boolean);
  if (!fresh.length) return;
  recentIds = [...new Set([...fresh, ...recentIds])].slice(0, 30);
  AsyncStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)).catch(() => {});
}
export const recentIngredients = (index: FoodIndex, limit = 8): Ingredient[] =>
  recentIds.map((id) => index.ingredients.get(id)).filter((i): i is Ingredient => !!i).slice(0, limit);

/** The units suggested for an ingredient, most usual first (any other unit is still allowed). */
export function unitsFor(index: FoodIndex, ingredientId: string, limit = 6): Unit[] {
  const ids = index.ingredientUnits[ingredientId] ?? ['u_g', 'u_kg', 'u_piece'];
  return ids
    .map((id) => index.units.get(id))
    .filter((u): u is Unit => !!u)
    .slice(0, limit);
}
