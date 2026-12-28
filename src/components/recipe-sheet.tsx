import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GrabHandle } from '@/components/grab-handle';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { type FoodIndex, loadFoodIndex, plainName, unitName } from '@/lib/food';
import type { Recipe } from '@/lib/recipe';
import { tr } from '@/lib/i18n';
import { Pressable } from '@/components/pressable';
import { Modal } from '@/components/tracked-modal';

/** The recipe of a post as a bottom sheet: servings and time, ingredients, then numbered steps. */
export function RecipeSheet({ recipe, visible, onClose }: { recipe: Recipe; visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  // Amounts and units picked with the ingredient search are shown with the ingredient; the unit names come from the lists on the phone.
  const [index, setIndex] = useState<FoodIndex | null>(null);
  const hasAmounts = !!recipe.quantities?.some(Boolean) || !!recipe.unit_ids?.some(Boolean);
  useEffect(() => {
    if (visible && hasAmounts) loadFoodIndex().then(setIndex);
  }, [visible, hasAmounts]);
  const amountOf = (i: number): { before: string; after: string } => {
    const qty = recipe.quantities?.[i] ?? '';
    const unit = index?.units.get(recipe.unit_ids?.[i] ?? '');
    // "to taste" and "as needed" go after the name; a number with a unit goes before it.
    if (unit && unit.dimension === 'qualitative') return { before: '', after: ` · ${unitName(unit)}` };
    return { before: [qty, unit ? unitName(unit) : ''].filter(Boolean).join(' '), after: '' };
  };
  // A bare number ("3", "10") means nothing on its own, so it gets its word.
  const bare = (v: string) => /^\d+$/.test(v.trim());
  const facts = [bare(recipe.servings) ? tr(`Serves ${recipe.servings.trim()}`) : recipe.servings, bare(recipe.minutes) ? tr(`${recipe.minutes.trim()} min`) : recipe.minutes].filter(Boolean).join(' · ');
  return (
    <Modal name="recipe" visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} accessibilityLabel="Close" />
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { height: Math.round(height * 0.7) }]}>
          <GrabHandle onClose={onClose} color={ui.border} />
          <Text style={styles.title}>Recipe</Text>
          {facts ? <Text verbatim style={styles.facts}>{facts}</Text> : null}
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
            {recipe.ingredients.length ? <Text style={styles.label}>INGREDIENTS</Text> : null}
            {recipe.ingredients.map((x, i) => (
              <View key={i}>
                {recipe.groups[i] ? <Text verbatim style={styles.group}>{recipe.groups[i]}</Text> : null}
              <View style={styles.row}>
                <View style={styles.bullet} />
                <Text verbatim style={styles.body}>
                  {amountOf(i).before ? `${amountOf(i).before} ` : ''}
                  {plainName(x)}
                  {amountOf(i).after}
                  {recipe.brands[i] ? <Text verbatim style={styles.brand}>{`  ·  ${recipe.brands[i]}`}</Text> : null}
                </Text>
              </View>
              </View>
            ))}
            {recipe.steps.length ? <Text style={styles.label}>STEPS</Text> : null}
            {recipe.steps.map((x, i) => (
              <View key={i} style={styles.row}>
                <View style={styles.num}>
                  <Text style={styles.numText}>{i + 1}</Text>
                </View>
                <Text verbatim style={styles.body}>{x}</Text>
              </View>
            ))}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(1,49,62,.5)' },
  sheet: { backgroundColor: ui.card, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22 },
  title: { fontFamily: fonts.extraBold, fontSize: 18, color: ui.deep },
  facts: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.muted, marginTop: 2 },
  label: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: colors.muted, marginTop: 16, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  bullet: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.teal, marginTop: 7 },
  num: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numText: { fontFamily: fonts.bold, fontSize: 12, color: colors.white },
  group: { fontFamily: fonts.extraBold, fontSize: 15, color: ui.deep, marginTop: 12, marginBottom: 2 },
  brand: { fontFamily: fonts.bold, fontSize: 13.5, color: ui.deepTeal },
  body: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: ui.deep },
});
