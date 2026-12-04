import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components/chip';
import { Field, formStyles, PickerSheet, SelectField, type SheetItem } from '@/components/form';
import { Text } from '@/components/text';
import { colors } from '@/constants/theme';
import { ABOUT_REASONS, ABOUT_SHARED_LINE, type AboutYou, birthYearOptions, DIETS, GENDERS, HOUSEHOLD_SIZES, householdLabel, toggleDiet } from '@/lib/about-you';

/**
 * Four optional questions (gender, birth year, household size, diet), each with its reason underneath so nobody feels watched.
 * Tapping a chosen chip again clears it. Used in sign-up step 3 and Edit profile.
 */
export function AboutYouFields({ value, onChange }: { value: AboutYou; onChange: (v: AboutYou) => void }) {
  const [items, setItems] = useState<SheetItem[] | null>(null);
  const set = (patch: Partial<AboutYou>) => onChange({ ...value, ...patch });

  function openYears() {
    const years = birthYearOptions();
    setItems([
      { label: 'Prefer not to say', selected: value.birthYear === null, onPress: () => set({ birthYear: null }) },
      ...years.map((y) => ({ label: String(y), selected: y === value.birthYear, onPress: () => set({ birthYear: y }) })),
    ]);
  }

  return (
    <View>
      <Text style={[formStyles.hint, { color: colors.muted }]}>{ABOUT_SHARED_LINE}</Text>
      <Field label="GENDER (OPTIONAL)">
        <View style={styles.row}>
          {GENDERS.map((g) => (
            <Chip key={g.value} label={g.label} on={value.gender === g.value} onPress={() => set({ gender: value.gender === g.value ? null : g.value })} />
          ))}
        </View>
      </Field>
      <Text style={[formStyles.hint, { color: colors.muted }]}>{ABOUT_REASONS.gender}</Text>
      <SelectField label="YEAR YOU WERE BORN (OPTIONAL)" value={value.birthYear ? String(value.birthYear) : 'Prefer not to say'} onPress={openYears} />
      <Text style={[formStyles.hint, { color: colors.muted }]}>{ABOUT_REASONS.birthYear}</Text>
      <Field label="PEOPLE YOU COOK FOR AT HOME (OPTIONAL)">
        <View style={styles.row}>
          {HOUSEHOLD_SIZES.map((n) => (
            <Chip key={n} label={householdLabel(n)} on={value.household === n} onPress={() => set({ household: value.household === n ? null : n })} />
          ))}
        </View>
      </Field>
      <Text style={[formStyles.hint, { color: colors.muted }]}>{ABOUT_REASONS.household}</Text>
      <Field label="HOW YOU EAT (OPTIONAL)">
        <View style={styles.row}>
          {DIETS.map((d) => (
            <Chip key={d.value} label={d.label} on={value.diet.includes(d.value)} onPress={() => set({ diet: toggleDiet(value.diet, d.value) })} />
          ))}
        </View>
      </Field>
      <Text style={[formStyles.hint, { color: colors.muted }]}>{ABOUT_REASONS.diet}</Text>
      <PickerSheet title="Year you were born" items={items} onClose={() => setItems(null)} searchable />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
