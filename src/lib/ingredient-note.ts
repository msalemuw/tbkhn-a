import { brandName, cleanQuantity, type FoodIndex, foodKey, ingredientName, searchIngredients, type Unit, unitName } from '@/lib/food';
import type { Recipe } from '@/lib/recipe';

// "Write it like a note": the cook types or pastes ingredient lines the way they write them in their notes, and this reads each line into
// an amount, a unit, an ingredient and a brand from our master lists. It only ever fills in what it is sure of: an ingredient is matched
// only on an exact name or spelling, a brand only if it is in our brand list (or written in brackets, which is kept as typed).
// Anything else is kept exactly as written, and the cook can fix it with one tap. Nothing is ever guessed silently.

export type NoteItem = {
  /** Which line of the note this came from (0 = first), so a fix can rewrite just that line. */
  line: number;
  /** The section title that starts at this ingredient ('' = none). */
  section: string;
  /** The ingredient as shown: the list's name when matched, otherwise the words as typed. */
  text: string;
  ingredientId: string;
  qty: string;
  unitId: string;
  brand: string;
  brandId: string;
};

const DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const western = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d] ?? d);
const VULGAR: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const round = (n: number) => String(Math.round(n * 10000) / 10000);

/** The amount at the start of a line ("2", "1.5", "1/2", "1 1/2", "½"), as a plain decimal string, and what is left. Ranges ("2-3") are not guessed. */
export function readQuantity(line: string): { qty: string; rest: string } {
  const s = western(line).trimStart();
  if (/^\d+(?:[.,٫]\d+)?\s*[-–—]\s*\d/.test(s)) return { qty: '', rest: line };
  let m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)(?!\d)/);
  if (m && Number(m[3]) > 0) return { qty: round(Number(m[1]) + Number(m[2]) / Number(m[3])), rest: s.slice(m[0].length).trimStart() };
  m = s.match(/^(\d+)\s*\/\s*(\d+)(?!\d)/);
  if (m && Number(m[2]) > 0) return { qty: round(Number(m[1]) / Number(m[2])), rest: s.slice(m[0].length).trimStart() };
  m = s.match(/^(\d+)?\s?([½¼¾⅓⅔⅛])/);
  if (m) return { qty: round(Number(m[1] ?? 0) + VULGAR[m[2]]), rest: s.slice(m[0].length).trimStart() };
  m = s.match(/^(\d+(?:[.,٫]\d+)?)/);
  if (m) {
    const q = cleanQuantity(m[1]);
    return q ? { qty: q, rest: s.slice(m[0].length).trimStart() } : { qty: '', rest: line };
  }
  return { qty: '', rest: line };
}

// Everyday short forms that the unit list may not spell out.
const SHORT: Record<string, string> = { g: 'u_g', gm: 'u_g', kg: 'u_kg', mg: 'u_mg', ml: 'u_ml', l: 'u_l', tsp: 'u_tsp', tbsp: 'u_tbsp', tbs: 'u_tbsp', oz: 'u_oz', lb: 'u_lb', lbs: 'u_lb', pc: 'u_piece', pcs: 'u_piece' };

const stripBrackets = (s: string) => s.replace(/\s*\([^)]*\)\s*/g, ' ').trim();

type Lookups = { units: Map<string, string>; brands: Map<string, string> };
const cache = new WeakMap<FoodIndex, Lookups>();
function lookups(index: FoodIndex): Lookups {
  const hit = cache.get(index);
  if (hit) return hit;
  const units = new Map<string, string>();
  for (const [k, id] of Object.entries(SHORT)) if (index.units.has(id)) units.set(k, id);
  for (const u of index.units.values()) {
    for (const name of [u.en, u.ar, stripBrackets(u.en), stripBrackets(u.ar), ...u.aliases]) {
      const k = foodKey(name);
      if (k && !units.has(k)) units.set(k, u.id);
    }
  }
  const brands = new Map<string, string>();
  for (const b of index.brandAliases) if (!brands.has(b.key)) brands.set(b.key, b.brand);
  const l = { units, brands };
  cache.set(index, l);
  return l;
}

/** The unit words used when a recipe is written back as a note (short, in the member's language). */
export const unitWord = (u: Unit) => stripBrackets(unitName(u));

// A line like "Method:" or "طريقة التحضير" ends the ingredients: what follows are the steps, never ingredients or brands.
const METHOD = /^[#*\s]*(method|steps|instructions|directions|preparation|how to (make|cook|prepare)( it)?|الطريقة|طريقة (التحضير|العمل|الطبخ)|الخطوات)\s*[:：]?[*\s]*$/i;
const methodLine = (lines: string[]) => lines.findIndex((l) => METHOD.test(l.trim()));

// A sentence that tells the cook what to do ("تخبز في فرن ساخن…", "Bake for 30 minutes in…") is a step, even without a "Method:" line.
const STEP_VERB = /^(bake|mix|preheat|whisk|stir|pour|fry|boil|add|knead|تخبز|نخبز|اخبزي|يخلط|نخلط|اخلطي|تخلط|اضربي|نضرب|يضرب|يضاف|تضاف|نضيف|ضيفي|سخني|نسخن|يقلب|نقلب|قلبي|يوضع|نضع|ضعي)\s/i;
const bare = (l: string) => l.trim().replace(/^\s*(?:(?:step\s*)?[\d\u0660-\u0669]+\s*[.):\-\u2013\u2014]|[-\u2013\u2014\u2022*·▪])\s*/i, '').trim();
const NUMBERED = /^\s*[\d\u0660-\u0669]+\s*[.)\-]\s+/;
const isStep = (l: string) => {
  const t = bare(l);
  const words = t.split(/\s+/).length;
  // Numbered sentences ("1. Prep the onions: thinly slice…") are steps too, unless what follows the number is an amount.
  return (words >= 6 && STEP_VERB.test(t)) || (words >= 8 && NUMBERED.test(l) && !readQuantity(t).qty);
};

// Titles people write without a ":" ("التوبينج...", "Sauce").
const TITLE_WORD = /^(?:for the |ل)?(topping|sauce|filling|frosting|dough|dressing|icing|glaze|التوبينج|الصوص|الصلصة|الحشو|الحشوة|العجينة|الكريمة|التزيين|للتزيين|التتبيلة)$/i;
// A line with an amount or a measure in it ("علبه زبادي ١٧٠ جم", "كوب جزر") is an ingredient, never a title.
const MEASURE = /\d|(?:^|\s)(علبه|علبة|كوب|كوباية|معلقه|معلقة|ملعقه|ملعقة|كيس|باكو|رشة|رشه|قالب|حبه|حبة|cup|cups|can|pack|pinch|tbsp|tsp)(?:\s|$)/i;

/** The steps in the note (those under a "Method:" line, and sentences that are clearly steps), without their numbers or bullets. */
export function noteSteps(note: string): string[] {
  const lines = note.split(/\r?\n/);
  const at = methodLine(lines);
  const inline = (at < 0 ? lines : lines.slice(0, at)).filter(isStep);
  return [...inline, ...(at < 0 ? [] : lines.slice(at + 1))].map((l) => bare(l).slice(0, 400)).filter(Boolean);
}

/** The note without its method part (used once the steps have moved to the Steps page). */
export function withoutSteps(note: string): string {
  const lines = note.split(/\r?\n/);
  const at = methodLine(lines);
  return (at < 0 ? lines : lines.slice(0, at)).filter((l) => !isStep(l)).join('\n').trimEnd();
}

/** The recipe with these steps added after the ones already there. */
export function addSteps(base: Recipe, steps: string[]): Recipe {
  return steps.length ? { ...base, steps: [...base.steps.filter((x) => x.trim()), ...steps].slice(0, 40) } : base;
}

/** Reads the note, line by line. A line that ends with ":" starts a section; every other line is one ingredient. */
export function parseNote(note: string, index: FoodIndex): NoteItem[] {
  const { units, brands } = lookups(index);
  const items: NoteItem[] = [];
  let section = '';
  const every = note.split(/\r?\n/);
  const end = methodLine(every);
  const all = end < 0 ? every : every.slice(0, end);
  all.forEach((raw, line) => {
    let s = raw.trim();
    if (!s || isStep(s)) return;
    const head = s.match(/^[#*\s]*(.+?)\s*[:：]\s*$/);
    if (head) {
      section = head[1].replace(/[*#]+/g, '').trim().slice(0, 50);
      return;
    }
    // A short line with no amount, right above lines that start with an amount, is a section title even without a ":" ("Noodles and vegetables", "Stir-fry sauce").
    // A title can also be a real ingredient name ("Stir-fry sauce"), so a known name only counts as a title when it has 2+ words and 2+ amount lines follow it.
    const clean = s.replace(/^[-–—•*·▪#\s]+/, '');
    const title = clean.replace(/[\s.…:：*#]+$/g, '');
    if (TITLE_WORD.test(title)) {
      section = title.slice(0, 50);
      return;
    }
    if (clean && !MEASURE.test(western(clean)) && !readQuantity(clean).qty && clean.split(/\s+/).length <= 6 && clean.length <= 50) {
      let follow = 0;
      for (const l of all.slice(line + 1)) {
        if (!l.trim()) continue;
        if (!readQuantity(l.trim().replace(/^[-–—•*·▪]\s+/, '')).qty) break;
        follow += 1;
      }
      if (follow) {
        const hit = searchIngredients(index, clean, 1)[0];
        const known = !!hit && hit.rank <= 1 && !hit.fuzzy;
        if (!known || (clean.split(/\s+/).length >= 2 && follow >= 2)) {
          section = clean.replace(/[*#]+/g, '').trim().slice(0, 50);
          return;
        }
      }
    }
    s = s.replace(/^[-–—•*·▪]\s+/, '');
    let { qty, rest } = readQuantity(s);
    let unitId = '';
    const tokens = () => rest.split(/\s+/).filter(Boolean);
    // The unit sits right after the amount ("2 cups flour", "500ml milk"); a unit with no amount is only taken for pinch-like units.
    const unitAt = (n: number) => units.get(foodKey(tokens().slice(0, n).join(' ')));
    const glued = rest.match(/^([a-zA-Z]{1,5})(?=\s|$)/);
    for (let n = Math.min(3, tokens().length); n >= 1 && !unitId; n--) {
      const id = unitAt(n);
      const u = id ? index.units.get(id) : undefined;
      if (id && u && (qty || u.dimension === 'informal')) {
        unitId = id;
        rest = tokens().slice(n).join(' ');
      }
    }
    void glued;
    rest = rest.replace(/^(of|من)\s+/i, '').trim();
    // "to taste" / "as needed" come after the ingredient.
    if (!unitId) {
      const t = tokens();
      for (let n = Math.min(3, t.length - 1); n >= 1 && !unitId; n--) {
        const id = units.get(foodKey(t.slice(-n).join(' ')));
        if (id === 'u_to_taste' || id === 'u_as_needed') {
          unitId = id;
          rest = t.slice(0, -n).join(' ');
        }
      }
    }
    // Brackets at the end are a brand only when they hold a brand from our list, or say so ("(brand: X)").
    // Anything else ("(washed)", "(about 5 minutes)") stays with the ingredient as written.
    let brand = '';
    let brandId = '';
    let extra = '';
    const paren = rest.match(/\(([^)]*)\)\s*$/);
    if (paren) {
      const inside = paren[1].trim();
      const said = inside.match(/^(?:brand|ماركة)\s*[:：]\s*(.{1,40})$/i);
      const id = brands.get(foodKey(said ? said[1] : inside));
      const known = id ? index.brands.get(id) : undefined;
      if (id && known) {
        brandId = id;
        brand = brandName(known);
      } else if (said) brand = said[1].trim();
      else extra = paren[0].trim();
      rest = rest.slice(0, paren.index).trim();
    }
    const whole = rest ? searchIngredients(index, rest, 1) : [];
    const wholeSure = whole.length > 0 && whole[0].rank <= 1 && !whole[0].fuzzy;
    // A brand from our brand list at the start or the end ("Juhayna milk", "cream Puck"), only if the rest still names something.
    if (!brand && rest && !wholeSure) {
      const t = rest.split(/\s+/);
      outer: for (let n = Math.min(3, t.length - 1); n >= 1; n--) {
        for (const [side, words, remain] of [
          ['start', t.slice(0, n), t.slice(n)],
          ['end', t.slice(-n), t.slice(0, -n)],
        ] as const) {
          void side;
          const id = brands.get(foodKey(words.join(' ')));
          if (id && remain.length) {
            brandId = id;
            brand = brandName(index.brands.get(id)!);
            rest = remain.join(' ');
            break outer;
          }
        }
      }
    }
    rest = rest.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!rest) return;
    // The ingredient: only an exact, unambiguous name or spelling is taken; otherwise the words stay as typed.
    const hits = searchIngredients(index, rest, 3);
    const top = hits[0];
    const sure = !!top && top.rank <= 1 && !top.ambiguous && !top.fuzzy && (hits.length === 1 || hits[1].rank > top.rank);
    items.push({
      line,
      section,
      text: [sure ? ingredientName(top.ingredient) : rest, extra].filter(Boolean).join(' ').slice(0, 120),
      ingredientId: sure ? top.ingredient.id : '',
      qty: unitId === 'u_to_taste' || unitId === 'u_as_needed' ? '' : qty,
      unitId,
      brand,
      brandId,
    });
    section = '';
  });
  return items;
}

/** How a brand is written back into a note so it is read as a brand again. */
function brandTag(brand: string, index: FoodIndex | null): string {
  return index && lookups(index).brands.has(foodKey(brand)) ? `(${brand})` : `(brand: ${brand})`;
}

/** The recipe lists for the note (servings and time are kept from `base`; steps under "Method:" are added to its steps). */
export function noteToRecipe(base: Recipe, items: NoteItem[], note = ''): Recipe {
  return {
    ...addSteps(base, noteSteps(note)),
    ingredients: items.map((i) => i.text),
    brands: items.map((i) => i.brand),
    groups: items.map((i) => i.section),
    ingredient_ids: items.map((i) => i.ingredientId),
    quantities: items.map((i) => i.qty),
    unit_ids: items.map((i) => i.unitId),
    brand_ids: items.map((i) => i.brandId),
  };
}

/** The recipe written as a note, one line per ingredient, so the cook can carry on typing. */
export function recipeToNote(r: Recipe, index: FoodIndex | null): string {
  const out: string[] = [];
  r.ingredients.forEach((text, i) => {
    if (!text.trim()) return;
    const g = (r.groups[i] ?? '').trim();
    if (g) out.push(`${g}:`);
    const unit = index && r.unit_ids?.[i] ? index.units.get(r.unit_ids[i]) : undefined;
    const qty = r.quantities?.[i] ?? '';
    const brand = (r.brands[i] ?? '').trim();
    const word = unit ? unitWord(unit) : '';
    const tail = unit && (unit.id === 'u_to_taste' || unit.id === 'u_as_needed');
    const line = tail ? `${text.trim()} ${word}` : [qty, word, text.trim()].filter(Boolean).join(' ');
    out.push(brand ? `${line} ${brandTag(brand, index)}` : line);
  });
  return out.join('\n');
}

/** Replaces one line of the note (a fix made by tapping a chip). */
export function replaceLine(note: string, line: number, text: string): string {
  const lines = note.split(/\r?\n/);
  if (line < 0 || line >= lines.length) return note;
  lines[line] = text;
  return lines.join('\n');
}

/** One ingredient written as a note line. */
export function itemLine(i: Pick<NoteItem, 'qty' | 'unitId' | 'text' | 'brand'>, index: FoodIndex): string {
  const unit = i.unitId ? index.units.get(i.unitId) : undefined;
  const tail = unit && (unit.id === 'u_to_taste' || unit.id === 'u_as_needed');
  const word = unit ? unitWord(unit) : '';
  const base = tail ? `${i.text} ${word}` : [i.qty, word, i.text].filter(Boolean).join(' ');
  return i.brand ? `${base} ${brandTag(i.brand, index)}` : base;
}
