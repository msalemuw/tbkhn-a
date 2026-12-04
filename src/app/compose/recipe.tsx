import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { KeyboardAvoidingView } from '@/components/keyboard-view';
import { Field, formStyles, PrimaryButton } from '@/components/form';
import { Text, TextInput } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { lang } from '@/lib/i18n';
import { brandName, cleanQuantity, clock, type FoodIndex, ingredientName, ingredientSearchOn, loadFoodIndex, searchBrands, searchIngredients, unitName, unitsFor } from '@/lib/food';
import { aligned, cleanRecipe, emptyRecipe, fetchBrandSuggestions, matchBrands, PARALLEL, type ParallelKey, peekRecipeDraft, type Recipe, setRecipeDraft } from '@/lib/recipe';
import { track } from '@/lib/track';

// The optional recipe on a post: servings and time, ingredients one per line, numbered steps. "Done" hands it back to the post screen.
export default function ComposeRecipe() {
  const [r, setR] = useState<Recipe>(() => {
    const d = peekRecipeDraft();
    if (!d) return emptyRecipe();
    // One empty line at the end to type into; every list that lines up with the ingredients gets one more empty slot.
    const next: Recipe = { ...d, ingredients: [...d.ingredients, ''], steps: [...d.steps, ''], brands: [...aligned(d, 'brands'), ''], groups: [...aligned(d, 'groups'), ''] };
    for (const k of PARALLEL) if (k !== 'brands' && k !== 'groups' && d[k]) next[k] = [...aligned(d, k), ''];
    return next;
  });
  // Brands other cooks already typed, offered while you type a brand (used when the ingredient search is off).
  const [known, setKnown] = useState<string[]>([]);
  const [brandFocus, setBrandFocus] = useState<number | null>(null);
  // The ingredient search: only when staff have switched it on and the lists are on the phone. Otherwise this screen is exactly as before.
  const [searchOn, setSearchOn] = useState(false);
  const [index, setIndex] = useState<FoodIndex | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [amountOpen, setAmountOpen] = useState<number | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const startedAt = useRef<Record<number, number | undefined>>({});
  const missed = useRef<Set<string>>(new Set());
  useEffect(() => {
    fetchBrandSuggestions().then(setKnown);
    ingredientSearchOn().then((on) => {
      setSearchOn(on);
      if (on) {
        // From now on this recipe carries the ingredient lists (all empty until something is picked).
        setR((x) => {
          const next = { ...x };
          for (const k of PARALLEL) if (k !== 'brands' && k !== 'groups') next[k] = aligned(x, k);
          return next;
        });
        loadFoodIndex().then(setIndex);
      }
    });
  }, []);
  const lists = searchOn ? PARALLEL : (['brands', 'groups'] as const);

  // Change one entry of a list that lines up with the ingredients.
  const setAt = (key: ParallelKey, i: number, v: string) => setR((x) => ({ ...x, [key]: aligned(x, key).map((c, j) => (j === i ? v : c)) }));
  const setBrand = (i: number, v: string) => setAt('brands', i, v);

  const setLine = (key: 'ingredients' | 'steps', i: number, v: string) => setR((x) => ({ ...x, [key]: x[key].map((s, j) => (j === i ? v : s)) }));
  const addLine = (key: 'ingredients' | 'steps', section = false) =>
    setR((x) => {
      if (key === 'steps') return { ...x, steps: [...x.steps, ''] };
      const next: Recipe = { ...x, ingredients: [...x.ingredients, ''] };
      for (const k of lists) next[k] = [...aligned(x, k), k === 'groups' && section ? ' ' : ''];
      return next;
    });
  // A section title is typed above its first ingredient; ' ' means "title not typed yet" (cleaned away if left empty).
  const setGroup = (i: number, v: string) => setAt('groups', i, v);
  const removeLine = (key: 'ingredients' | 'steps', i: number) => {
    if (key === 'ingredients' && r.ingredient_ids?.[i]) track('ingredient_removed', { id: r.ingredient_ids[i], type: 'ingredient' });
    setR((x) => {
      if (key === 'steps') return { ...x, steps: x.steps.length > 1 ? x.steps.filter((_, j) => j !== i) : [''] };
      if (x.ingredients.length <= 1) {
        const blank: Recipe = { ...x, ingredients: [''] };
        for (const k of lists) blank[k] = [''];
        return blank;
      }
      const next: Recipe = { ...x, ingredients: x.ingredients.filter((_, j) => j !== i) };
      for (const k of lists) {
        const cur = aligned(x, k);
        // Removing the first ingredient of a section hands the section title to the next one.
        const moved = k === 'groups' ? cur.map((g, j) => (j === i + 1 && !g.trim() ? cur[i] : g)) : cur;
        next[k] = moved.filter((_, j) => j !== i);
      }
      return next;
    });
    setAmountOpen(null);
  };

  // Typing in an ingredient line: if the words no longer match what was picked, the pick is dropped and the text is simply kept as typed.
  const typeIngredient = (i: number, v: string) => {
    if (startedAt.current[i] === undefined) startedAt.current[i] = clock();
    setR((x) => {
      const id = x.ingredient_ids?.[i];
      const ing = id && index ? index.ingredients.get(id) : null;
      const same = !!ing && (v === ing.en || v === ing.ar);
      return {
        ...x,
        ingredients: x.ingredients.map((s, j) => (j === i ? v : s)),
        ...(id && !same ? { ingredient_ids: aligned(x, 'ingredient_ids').map((c, j) => (j === i ? '' : c)) } : {}),
      };
    });
  };
  const pickIngredient = (i: number, id: string, label: string, rank: number, fuzzy: boolean) => {
    setR((x) => ({ ...x, ingredients: x.ingredients.map((s, j) => (j === i ? label : s)), ingredient_ids: aligned(x, 'ingredient_ids').map((c, j) => (j === i ? id : c)) }));
    track('ingredient_selected', { id, type: 'ingredient', props: { rank, fuzzy, ms: clock() - (startedAt.current[i] ?? clock()) } });
    startedAt.current[i] = undefined;
    setFocus(null);
  };
  const pickBrand = (i: number, id: string, label: string) => {
    setR((x) => ({ ...x, brands: aligned(x, 'brands').map((c, j) => (j === i ? label : c)), brand_ids: aligned(x, 'brand_ids').map((c, j) => (j === i ? id : c)) }));
    track('brand_selected', { id, type: 'brand' });
    setBrandFocus(null);
  };
  const typeBrand = (i: number, v: string) => {
    setBrand(i, v);
    if (r.brand_ids?.[i]) setAt('brand_ids', i, '');   // a typed brand is not a brand from the list
  };
  // Nothing matched: keep the words, let the member publish, and tell staff once (the typed words are the member's own recipe text).
  const noteMiss = (i: number) => {
    const text = (r.ingredients[i] ?? '').trim();
    if (!searchOn || !index || text.length < 2 || r.ingredient_ids?.[i]) return;
    if (searchIngredients(index, text, 1).length) return;
    const key = text.toLowerCase();
    if (missed.current.has(key)) return;
    missed.current.add(key);
    track('ingredient_search_miss', { props: { q: text.slice(0, 60) } });
  };
  // Optional: several ingredients at once. Each line is kept exactly as written and checked later; nothing is guessed.
  const addPasted = () => {
    const lines = pasted.split(/\r?\n/).map((l) => l.trim().slice(0, 120)).filter(Boolean).slice(0, 40);
    if (lines.length) {
      setR((x) => {
        const keepFrom = x.ingredients.findIndex((s, i) => i === x.ingredients.length - 1 && !s.trim());
        const base = keepFrom >= 0 ? x.ingredients.slice(0, keepFrom) : x.ingredients;
        const next: Recipe = { ...x, ingredients: [...base, ...lines, ''] };
        for (const k of lists) next[k] = [...aligned(x, k).slice(0, base.length), ...lines.map(() => ''), ''];
        return next;
      });
    }
    setPasted('');
    setPasteOpen(false);
  };

  function done() {
    setRecipeDraft(cleanRecipe(r));
    router.back();
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable hitSlop={12} onPress={() => router.back()} accessibilityLabel="Close" style={styles.closeHit}>
          <MaterialIcons name="arrow-back" size={28} color={colors.ink} />
        </Pressable>
        <Text style={styles.topTitle}>Recipe</Text>
        <View style={styles.closeHit} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
          <View style={styles.two}>
            <View style={{ flex: 1 }}>
              <Field label="SERVINGS">
                <TextInput value={r.servings} onChangeText={(v) => setR((x) => ({ ...x, servings: v }))} placeholder="e.g. 4 people" placeholderTextColor={colors.faint} maxLength={30} style={formStyles.input} accessibilityLabel="Servings" />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="COOKING TIME">
                <TextInput value={r.minutes} onChangeText={(v) => setR((x) => ({ ...x, minutes: v }))} placeholder="e.g. 45 min" placeholderTextColor={colors.faint} maxLength={30} style={formStyles.input} accessibilityLabel="Cooking time" />
              </Field>
            </View>
          </View>

          <Text style={styles.label}>INGREDIENTS</Text>
          {r.ingredients.map((line, i) => {
            const id = r.ingredient_ids?.[i] ?? '';
            const picked = searchOn && index && id ? index.ingredients.get(id) : null;
            // Suggestions appear while this line is being typed; a picked line shows no list.
            const hits = searchOn && index && focus === i && !picked && line.trim().length >= 2 ? searchIngredients(index, line) : [];
            const showNone = searchOn && !!index && focus === i && !picked && line.trim().length >= 2 && hits.length === 0;
            const qty = r.quantities?.[i] ?? '';
            const unit = r.unit_ids?.[i] ?? '';
            const unitLabel = index && unit ? (index.units.get(unit) ? unitName(index.units.get(unit)!) : '') : '';
            const brandHits = searchOn && index && brandFocus === i && !(r.brand_ids?.[i]) ? searchBrands(index, r.brands[i] ?? '') : [];
            return (
              <View key={i} style={styles.ingredient}>
                {(r.groups[i] ?? '') !== '' ? (
                  <View style={styles.line}>
                    <TextInput value={r.groups[i] === ' ' ? '' : r.groups[i]} onChangeText={(v) => setGroup(i, v === '' ? ' ' : v)} placeholder="Section title, e.g. For the Alfredo sauce" placeholderTextColor={colors.faint} maxLength={50} style={[formStyles.input, styles.lineInput, styles.groupInput]} accessibilityLabel={`Section title for ingredient ${i + 1}`} />
                    <Pressable hitSlop={8} onPress={() => setGroup(i, '')} accessibilityLabel="Remove section title">
                      <MaterialIcons name="close" size={20} color={colors.muted} />
                    </Pressable>
                  </View>
                ) : null}
                <View style={styles.line}>
                  <TextInput
                    value={line}
                    onChangeText={(v) => (searchOn ? typeIngredient(i, v) : setLine('ingredients', i, v))}
                    onFocus={() => setFocus(i)}
                    onBlur={() => {
                      noteMiss(i);
                      setFocus((f) => (f === i ? null : f));
                    }}
                    placeholder={searchOn ? 'Ingredient, e.g. chicken breast' : 'e.g. 500 g chicken'}
                    placeholderTextColor={colors.faint}
                    maxLength={120}
                    style={[formStyles.input, styles.lineInput]}
                    accessibilityLabel={`Ingredient ${i + 1}`}
                  />
                  <Pressable hitSlop={8} onPress={() => removeLine('ingredients', i)} accessibilityLabel="Remove ingredient">
                    <MaterialIcons name="close" size={20} color={colors.muted} />
                  </Pressable>
                </View>
                {hits.length ? (
                  <View>
                    {hits[0].fuzzy ? <Text style={styles.hint}>Did you mean?</Text> : null}
                    {hits[0].ambiguous ? <Text style={styles.hint}>Which one?</Text> : null}
                    <View style={styles.chips}>
                      {hits.map((h) => {
                        const other = lang === 'ar' ? h.ingredient.en : h.ingredient.ar;
                        return (
                          <Pressable key={h.ingredient.id} style={styles.chip} onPress={() => pickIngredient(i, h.ingredient.id, ingredientName(h.ingredient), h.rank, h.fuzzy)} accessibilityRole="button" accessibilityLabel={`Use ${ingredientName(h.ingredient)}`}>
                            <Text verbatim style={styles.chipText}>
                              {ingredientName(h.ingredient)}
                              {h.ambiguous && other ? <Text verbatim style={styles.chipHint}>{`  ${other}`}</Text> : null}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
                {showNone ? <Text style={styles.hint}>Not in the list. We keep what you typed.</Text> : null}
                {searchOn && line.trim() ? (
                  <Pressable hitSlop={6} onPress={() => setAmountOpen((o) => (o === i ? null : i))} accessibilityRole="button" accessibilityLabel={`Amount for ingredient ${i + 1}`} style={styles.amountLink}>
                    <MaterialIcons name={amountOpen === i ? 'expand-less' : 'expand-more'} size={18} color={colors.teal} />
                    {qty || unitLabel ? <Text verbatim style={styles.addText}>{[qty, unitLabel].filter(Boolean).join(' ')}</Text> : <Text style={styles.addText}>Amount</Text>}
                  </Pressable>
                ) : null}
                {searchOn && amountOpen === i ? (
                  <View style={styles.amount}>
                    <TextInput
                      value={qty}
                      onChangeText={(v) => setAt('quantities', i, v.replace(/[^0-9٠-٩۰-۹.,،٫]/g, '').slice(0, 9))}
                      onBlur={() => setAt('quantities', i, cleanQuantity(qty))}
                      placeholder="Amount"
                      placeholderTextColor={colors.faint}
                      keyboardType="decimal-pad"
                      maxLength={9}
                      style={[formStyles.input, styles.qtyInput]}
                      accessibilityLabel={`Amount for ingredient ${i + 1}`}
                    />
                    <View style={styles.chips}>
                      {(index ? unitsFor(index, id || '__none__', 7) : []).map((u) => (
                        <Pressable key={u.id} style={[styles.chip, unit === u.id && styles.chipOn]} onPress={() => setAt('unit_ids', i, unit === u.id ? '' : u.id)} accessibilityRole="button" accessibilityState={{ selected: unit === u.id }} accessibilityLabel={unitName(u)}>
                          <Text verbatim style={styles.chipText}>{unitName(u)}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <TextInput
                  value={r.brands[i] ?? ''}
                  onChangeText={(v) => (searchOn ? typeBrand(i, v) : setBrand(i, v))}
                  onFocus={() => setBrandFocus(i)}
                  onBlur={() => setBrandFocus((f) => (f === i ? null : f))}
                  placeholder="Brand (optional)"
                  placeholderTextColor={colors.faint}
                  maxLength={40}
                  style={[formStyles.input, styles.brandInput]}
                  accessibilityLabel={`Brand for ingredient ${i + 1}`}
                />
                {brandFocus === i && !searchOn ? (
                  <View style={styles.chips}>
                    {matchBrands(known, r.brands[i] ?? '').map((b) => (
                      <Pressable key={b} style={styles.chip} onPress={() => setBrand(i, b)} accessibilityRole="button" accessibilityLabel={`Use ${b}`}>
                        <Text verbatim style={styles.chipText}>{b}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {brandHits.length ? (
                  <View style={styles.chips}>
                    {brandHits.map((b) => (
                      <Pressable key={b.id} style={styles.chip} onPress={() => pickBrand(i, b.id, brandName(b))} accessibilityRole="button" accessibilityLabel={`Use ${brandName(b)}`}>
                        <Text verbatim style={styles.chipText}>{brandName(b)}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
          <Pressable style={styles.add} onPress={() => addLine('ingredients')} accessibilityRole="button">
            <MaterialIcons name="add" size={20} color={colors.teal} />
            <Text style={styles.addText}>Add ingredient</Text>
          </Pressable>
          <Pressable style={styles.add} onPress={() => addLine('ingredients', true)} accessibilityRole="button">
            <MaterialIcons name="segment" size={20} color={colors.teal} />
            <Text style={styles.addText}>Add a section (e.g. For the sauce)</Text>
          </Pressable>
          {searchOn ? (
            <>
              <Pressable style={styles.add} onPress={() => setPasteOpen((o) => !o)} accessibilityRole="button">
                <MaterialIcons name="content-paste" size={20} color={colors.teal} />
                <Text style={styles.addText}>Paste a list</Text>
              </Pressable>
              {pasteOpen ? (
                <View>
                  <TextInput value={pasted} onChangeText={setPasted} placeholder="One ingredient per line" placeholderTextColor={colors.faint} multiline maxLength={4000} style={[formStyles.input, styles.pasteInput]} accessibilityLabel="Ingredients to paste" />
                  <PrimaryButton label="Add these" onPress={addPasted} style={{ marginTop: 8 }} />
                </View>
              ) : null}
            </>
          ) : null}

          <Text style={styles.label}>STEPS</Text>
          {r.steps.map((line, i) => (
            <View key={i} style={styles.line}>
              <View style={styles.num}>
                <Text style={styles.numText}>{i + 1}</Text>
              </View>
              <TextInput value={line} onChangeText={(v) => setLine('steps', i, v)} placeholder="Describe this step" placeholderTextColor={colors.faint} multiline maxLength={400} style={[formStyles.input, styles.lineInput]} accessibilityLabel={`Step ${i + 1}`} />
              <Pressable hitSlop={8} onPress={() => removeLine('steps', i)} accessibilityLabel="Remove step">
                <MaterialIcons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
          ))}
          <Pressable style={styles.add} onPress={() => addLine('steps')} accessibilityRole="button">
            <MaterialIcons name="add" size={20} color={colors.teal} />
            <Text style={styles.addText}>Add step</Text>
          </Pressable>

          <PrimaryButton label="Done" onPress={done} style={{ marginTop: 22 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12 },
  topTitle: { fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink },
  closeHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  pad: { paddingHorizontal: 18, paddingBottom: 30 },
  two: { flexDirection: 'row', gap: 12 },
  label: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: colors.muted, marginTop: 18, marginBottom: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  lineInput: { flex: 1 },
  ingredient: { marginBottom: 8 },
  groupInput: { fontFamily: fonts.bold },
  brandInput: { marginTop: 0, marginBottom: 2, fontSize: 14, paddingVertical: 8, marginLeft: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: colors.lightBlue, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.teal },
  chipHint: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  hint: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted, marginTop: 4 },
  amountLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 4 },
  amount: { marginBottom: 6 },
  qtyInput: { fontSize: 14, paddingVertical: 8, marginBottom: 6, maxWidth: 140 },
  pasteInput: { minHeight: 110, textAlignVertical: 'top' },
  chipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink },
  num: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fonts.bold, fontSize: 12, color: colors.white },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  addText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
});
