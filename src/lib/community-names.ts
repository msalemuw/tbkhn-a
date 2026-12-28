// Keeps community data clean: the same key the database uses to refuse duplicates, plus "did you mean" matching.

/** Case, spaces, punctuation and Arabic letter variants removed (mirrors communities.name_key in 0006). */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

// Names people use for the same area. Typing any one of them finds communities carrying any of the others.
const AREA_NAMES = [
  ['Heliopolis', 'مصر الجديدة', 'هليوبوليس', 'Masr al-Gadida', 'Masr el Gedida', 'Misr el Gedida'],
  ['Fifth Settlement', '5th Settlement', 'التجمع الخامس', 'التجمع', 'Tagamoa', 'El Tagamoa', 'Tagamo3'],
  ['Sheikh Zayed', 'الشيخ زايد', 'زايد', 'Zayed'],
  ['6th of October', '6 October', 'October', '6 أكتوبر', '٦ أكتوبر', 'أكتوبر'],
  ['Maadi', 'المعادي', 'معادي'],
  ['Zamalek', 'الزمالك', 'زمالك'],
  ['Nasr City', 'مدينة نصر', 'Madinet Nasr'],
  ['Madinaty', 'مدينتي'],
  ['Al Rehab', 'El Rehab', 'Rehab', 'الرحاب', 'رحاب'],
  ['Mokattam', 'Moqattam', 'المقطم', 'مقطم'],
  ['Downtown', 'وسط البلد', 'Wust el Balad', 'West el Balad'],
  ['Dokki', 'Doki', 'الدقي', 'دقي'],
  ['Mohandessin', 'Mohandeseen', 'Mohandiseen', 'المهندسين', 'مهندسين'],
  ['Giza', 'Gizah', 'الجيزة', 'جيزة'],
].map((names) => names.map(nameKey));

/** Everything to look for when someone searches `q`: what they typed, plus the other names of that area. */
export function searchKeys(q: string): string[] {
  const k = nameKey(q);
  if (k.length < 4) return [k];
  const others = AREA_NAMES.filter((names) => names.some((n) => n.startsWith(k))).flat();
  return [...new Set([k, ...others])];
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Existing communities that look like what was typed: same, one inside the other, or a typo or two away. */
export function similarNames<T extends { name: string }>(typed: string, existing: T[]): { exact: T | null; close: T[] } {
  const key = nameKey(typed);
  if (key.length < 2) return { exact: null, close: [] };
  let exact: T | null = null;
  const close: T[] = [];
  for (const c of existing) {
    const k = nameKey(c.name);
    if (k === key) exact = c;
    else if ((key.length >= 3 && (k.includes(key) || key.includes(k))) || distance(k, key) <= (key.length >= 8 ? 2 : 1)) close.push(c);
  }
  return { exact, close: close.slice(0, 3) };
}
