/** The four optional "About you" answers. Fixed lists so every answer groups the same way (see supabase 0091). */
export type AboutYou = {
  gender: 'female' | 'male' | null;
  birthYear: number | null;
  household: number | null;
  diet: string[];
};

export const EMPTY_ABOUT: AboutYou = { gender: null, birthYear: null, household: null, diet: [] };

export const GENDERS: { value: 'female' | 'male'; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
];

/** 1 to 7, then 8 meaning "8 or more". */
export const HOUSEHOLD_SIZES = [1, 2, 3, 4, 5, 6, 7, 8];
export const householdLabel = (n: number) => (n >= 8 ? '8+' : String(n));

export const DIETS: { value: string; label: string }[] = [
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'gluten_free', label: 'Gluten free' },
  { value: 'dairy_free', label: 'Dairy free' },
  { value: 'low_carb', label: 'Low carb' },
  { value: 'none', label: 'No special diet' },
];

/** Youngest birth year offered. Until legal confirms a minimum age this is 13 years back. */
export const MIN_AGE = 13;
export const OLDEST_BIRTH_YEAR = 1930;

export function birthYearOptions(): number[] {
  const newest = new Date().getFullYear() - MIN_AGE;
  const out: number[] = [];
  for (let y = newest; y >= OLDEST_BIRTH_YEAR; y--) out.push(y);
  return out;
}

/** Picking "No special diet" clears the rest; picking anything else clears "No special diet". */
export function toggleDiet(diet: string[], value: string): string[] {
  if (value === 'none') return diet.includes('none') ? [] : ['none'];
  const rest = diet.filter((d) => d !== 'none');
  return rest.includes(value) ? rest.filter((d) => d !== value) : [...rest, value];
}

export const hasAboutAnswers = (a: AboutYou) => a.gender !== null || a.birthYear !== null || a.household !== null || a.diet.length > 0;

/** The profiles columns to save. about_done_at marks that the question was seen (answered or skipped). */
export function aboutColumns(a: AboutYou) {
  return {
    gender: a.gender,
    birth_year: a.birthYear,
    household_size: a.household,
    diet: a.diet.length ? a.diet : null,
  };
}

export const ABOUT_SHARED_LINE = 'All optional. Used only to make recipes and posts fit you. Companies only ever see combined totals, never your name.';
export const ABOUT_REASONS = {
  gender: 'Helps us show you dishes people like you enjoy.',
  birthYear: 'Only the year. Helps us suggest food for your age group.',
  household: 'This helps show you recipes with the right portions.',
  diet: 'So we can show you food that fits how you eat.',
};
