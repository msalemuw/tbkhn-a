import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { closeKeyboard, KeyboardAvoidingView } from '@/components/keyboard-view';
import { Field, formStyles, PrimaryButton } from '@/components/form';
import { Text, TextInput } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { lang } from '@/lib/i18n';
import { brandName, cleanQuantity, clock, type FoodIndex, ingredientName, ingredientSearchOn, loadFoodIndex, loadRecentIngredients, recentIngredients, rememberIngredients, searchBrands, searchIngredients, unitName, unitsFor } from '@/lib/food';
import { aligned, cleanRecipe, clearRecipeWip, emptyRecipe, fetchBrandSuggestions, fixSections, loadRecipeWip, matchBrands, PARALLEL, type ParallelKey, peekRecipeDraft, peekRecipeResume, type Recipe, recipeHasText, type RecipeWip, saveRecipeWip, setRecipeDraft } from '@/lib/recipe';
import { addSteps, itemLine, type NoteItem, noteSteps, noteToRecipe, parseNote, recipeToNote, replaceLine, withoutSteps } from '@/lib/ingredient-note';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';
import { Alert } from '@/lib/alert';

// The optional recipe on a post: servings and time, ingredients one per line, numbered steps. "Done" hands it back to the post screen.
export default function ComposeRecipe() {
  const [r, setR] = useState<Recipe>(() => {
    const d0 = peekRecipeDraft();
    if (!d0) return emptyRecipe();
    const d = fixSections(d0);
    // One empty line at the end to type into; every list that lines up with the ingredients gets one more empty slot.
    const next: Recipe = { ...d, ingredients: [...d.ingredients, ''], steps: [...d.steps, ''], brands: [...aligned(d, 'brands'), ''], groups: [...aligned(d, 'groups'), ''] };
    for (const k of PARALLEL) if (k !== 'brands' && k !== 'groups' && d[k]) next[k] = [...aligned(d, k), ''];
    return next;
  });
  // Brands other cooks already typed, offered while you type a brand (used when the ingredient search is off).
  const [known, setKnown] = useState<string[]>([]);
  // Bumped after a big paste so the step boxes are rebuilt (iPhone keeps a pasted box tall otherwise).
  const [pasteRound, setPasteRound] = useState(0);
  const [brandFocus, setBrandFocus] = useState<number | null>(null);
  // The ingredient search: only when staff have switched it on and the lists are on the phone. Otherwise this screen is exactly as before.
  const [searchOn, setSearchOn] = useState(false);
  const [index, setIndex] = useState<FoodIndex | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [amountOpen, setAmountOpen] = useState<number | null>(null);
  // The brand box stays hidden behind a small "+ Brand" pill until it is wanted, so each ingredient is one clean line.
  const [brandOpen, setBrandOpen] = useState<number | null>(null);
  // The recipe is filled in three short pages, like sign-up: 0 Basics, 1 Ingredients, 2 Steps.
  const [page, setPage] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  // Write mode: the cook types ingredients like a note and we read them (amount, unit, ingredient, brand); rows mode is the fix-it editor.
  const [mode, setMode] = useState<'write' | 'rows'>('rows');
  const [note, setNote] = useState('');
  const [fixLine, setFixLine] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const [fixBrand, setFixBrand] = useState('');
  const items = useMemo(() => (index ? parseNote(note, index) : []), [note, index]);
  // An unfinished recipe saved on the phone: offered once, only when this screen opens empty.
  const [recover, setRecover] = useState<RecipeWip | null>(null);
  const recovered = useRef(false);
  // Opened with a recipe already handed over (editing one): nothing is saved, so it never comes back as an "unfinished" new recipe.
  const [editing] = useState(() => !!peekRecipeDraft());
  const startedAt = useRef<Record<number, number | undefined>>({});
  const missed = useRef<Set<string>>(new Set());
  // Save what is on screen a moment after each change (never while an offered recovery is still waiting for an answer).
  useEffect(() => {
    if (editing || recover || !(recipeHasText(r) || note.trim())) return;
    const t = setTimeout(() => saveRecipeWip({ r, note, mode }), 600);
    return () => clearTimeout(t);
  }, [r, note, mode, recover, editing]);
  useEffect(() => {
    if (!peekRecipeDraft()) {
      loadRecipeWip().then((w) => {
        const has = !!w && (recipeHasText(w.r) || !!w.note.trim());
        // Finishing a saved post draft: its unfinished recipe opens as it was left, with nothing to confirm.
        if (w && has && peekRecipeResume()) {
          recovered.current = true;
          setR(fixSections(w.r));
          setNote(w.note);
          setMode(w.mode);
        } else setRecover(has ? w : null);
      });
    }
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
        // Both are read before the first suggestions are drawn, so the recent list is there from the start.
        Promise.all([loadRecentIngredients(), loadFoodIndex()]).then(([, ix]) => {
          setIndex(ix);
          // A recipe with nothing typed yet starts in Write mode; an existing recipe keeps the rows it was made with.
          if (ix && !recovered.current && !peekRecipeDraft()?.ingredients.some((t) => t.trim())) setMode('write');
          // An older recipe (plain text lines, nothing read yet) opens as a note so the amounts and units are read for the cook to confirm.
          const old = peekRecipeDraft();
          if (ix && !recovered.current && old && old.ingredients.some((t) => t.trim()) && !old.ingredient_ids?.some(Boolean) && !old.quantities?.some(Boolean) && !old.unit_ids?.some(Boolean)) {
            setNote(recipeToNote(old, ix));
            setMode('write');
          }
        });
      }
    });
  }, []);
  const lists = searchOn ? PARALLEL : (['brands', 'groups'] as const);

  // Change one entry of a list that lines up with the ingredients.
  const setAt = (key: ParallelKey, i: number, v: string) => setR((x) => ({ ...x, [key]: aligned(x, key).map((c, j) => (j === i ? v : c)) }));
  const setBrand = (i: number, v: string) => setAt('brands', i, v);

  const setLine = (key: 'ingredients' | 'steps', i: number, v: string) => setR((x) => ({ ...x, [key]: x[key].map((s, j) => (j === i ? v : s)) }));
  // Typing or pasting several lines into one step splits them into steps (a pasted method works at once, Return starts the next step).
  // A leading "1.", "2)", "Step 3:" or a bullet is dropped because the steps are numbered for you.
  const setStepText = (i: number, v: string) => {
    // A method pasted as one paragraph ("1. Heat oil 2. Add beef ...") is split at its numbers too.
    if (!/\r?\n/.test(v) && /(^|\s)1[.)]\s+\S/.test(v) && /\s2[.)]\s+\S/.test(v)) v = v.replace(/\s+(?=\d{1,2}[.)]\s)/g, '\n');
    // The box accepts a long paste (so every step arrives); one step itself stays at 400 characters.
    if (!/\r?\n/.test(v)) return setLine('steps', i, v.slice(0, 400));
    const parts = v
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:(?:step\s*)?[\d\u0660-\u0669]+\s*[.):\-\u2013\u2014]|[-\u2022*])\s*/i, '').trim().slice(0, 400))
      .filter(Boolean);
    if (/\n\s*$/.test(v)) parts.push('');
    if (!parts.length) return;
    if (v.length > 200) setPasteRound((n) => n + 1);
    setR((x) => ({ ...x, steps: [...x.steps.slice(0, i), ...parts, ...x.steps.slice(i + 1)].slice(0, 40) }));
  };
  const addLine = (key: 'ingredients' | 'steps', section = false) =>
    setR((x) => {
      if (key === 'steps') return { ...x, steps: [...x.steps, ''] };
      const next: Recipe = { ...x, ingredients: [...x.ingredients, ''] };
      for (const k of lists) next[k] = [...aligned(x, k), k === 'groups' && section ? ' ' : ''];
      return next;
    });
  // A new ingredient right after line `idx` (inside the same section); every list that lines up with the ingredients gets an empty slot there.
  const addAfter = (idx: number) =>
    setR((x) => {
      const put = <T,>(list: T[], v: T) => [...list.slice(0, idx + 1), v, ...list.slice(idx + 1)];
      const next: Recipe = { ...x, ingredients: put(x.ingredients, '') };
      for (const k of lists) next[k] = put(aligned(x, k), '');
      return next;
    });
  // A section title is typed above its first ingredient; ' ' means "title not typed yet" (cleaned away if left empty).
  const setGroup = (i: number, v: string) => setAt('groups', i, v);
  // The X on a section removes the section and every ingredient under it (after one confirmation).
  const removeSection = (items: number[]) =>
    Alert.alert('Remove this section?', 'The section title and every ingredient under it will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          setR((x) => {
            const gone = new Set(items);
            if (gone.size >= x.ingredients.length) {
              const blank: Recipe = { ...x, ingredients: [''] };
              for (const k of lists) blank[k] = [''];
              return blank;
            }
            const next: Recipe = { ...x, ingredients: x.ingredients.filter((_, j) => !gone.has(j)) };
            for (const k of lists) next[k] = aligned(x, k).filter((_, j) => !gone.has(j));
            return next;
          }),
      },
    ]);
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
    setBrandOpen(null);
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

  const writing = mode === 'write' && searchOn && !!index;
  const toRows = () => {
    setR((x) => {
      const n = noteToRecipe(x, items, note);
      const next: Recipe = { ...n, ingredients: [...n.ingredients, ''], steps: [...n.steps.filter((t) => t.trim()), ''] };
      for (const k of PARALLEL) next[k] = [...aligned(n, k), ''];
      return next;
    });
    setMode('rows');
  };
  const toWrite = () => {
    setNote(recipeToNote(r, index));
    setFixLine(null);
    setMode('write');
  };
  // Fixing a chip rewrites just that line of the note, so the note stays the one source.
  const fixItem = (it: NoteItem, patch: Partial<NoteItem>) => {
    if (!index) return;
    setNote((n) => replaceLine(n, it.line, itemLine({ ...it, ...patch }, index)));
    setFixLine(null);
    setFixBrand('');
  };

  // Leaving with words on the screen keeps them: the recipe goes back to the post (and its saved draft) as it stands, never lost.
  function go(n: number) {
    closeKeyboard();
    // Steps written under "Method:" in the note move to the Steps page as you leave the ingredients.
    const moved = writing ? noteSteps(note) : [];
    if (moved.length) {
      setR((x) => {
        const next = addSteps(x, moved);
        return { ...next, steps: [...next.steps, ''] };
      });
      setNote(withoutSteps(note));
    }
    setPage(n);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  function done() {
    // How clean the note was: counts only, never the words (the words are saved with the recipe itself).
    if (writing) {
      track('recipe_note_parsed', {
        props: {
          lines: items.length,
          matched: items.filter((i) => i.ingredientId).length,
          typed: items.filter((i) => !i.ingredientId).length,
          brand_matched: items.filter((i) => i.brandId).length,
          brand_typed: items.filter((i) => i.brand && !i.brandId).length,
          units: items.filter((i) => i.unitId).length,
        },
      });
    }
    const finished = writing ? noteToRecipe(r, items, note) : r;
    rememberIngredients(finished.ingredient_ids ?? []);
    handedOver.current = true;
    setRecipeDraft(cleanRecipe(finished));
    router.back();
  }

  // Leaving this screen any other way (swipe back, the phone's back gesture) keeps what is typed too: it goes to the post and its draft.
  const handedOver = useRef(false);
  const latest = useRef<Recipe | null>(null);
  useEffect(() => {
    const has = recipeHasText(r) || !!note.trim();
    latest.current = has ? (writing ? noteToRecipe(r, items, note) : r) : null;
  }, [r, note, writing, items]);
  useFocusEffect(
    useCallback(
      () => () => {
        const l = latest.current;
        if (l && !handedOver.current) setRecipeDraft(cleanRecipe(l));
      },
      [],
    ),
  );

  // Ingredients grouped into sections: a section starts at a line that has a title; lines before the first title belong to the main list.
  const sections: { title: number | null; items: number[] }[] = [];
  r.ingredients.forEach((_, i) => {
    const titled = (r.groups[i] ?? '') !== '';
    if (titled || !sections.length) sections.push({ title: titled ? i : null, items: [i] });
    else sections[sections.length - 1].items.push(i);
  });

  const renderIngredient = (i: number, n: number) => {
    const line = r.ingredients[i] ?? '';
    const id = r.ingredient_ids?.[i] ?? '';
    const picked = searchOn && index && id ? index.ingredients.get(id) : null;
    // Suggestions appear while this line is being typed; a picked line shows no list.
    const hits = searchOn && index && focus === i && !picked && line.trim().length >= 2 ? searchIngredients(index, line) : [];
    const showNone = searchOn && !!index && focus === i && !picked && line.trim().length >= 2 && hits.length === 0;
    const qty = r.quantities?.[i] ?? '';
    const unit = r.unit_ids?.[i] ?? '';
    const unitLabel = index && unit ? (index.units.get(unit) ? unitName(index.units.get(unit)!) : '') : '';
    const brandHits = searchOn && index && brandFocus === i && !(r.brand_ids?.[i]) ? searchBrands(index, r.brands[i] ?? '') : [];
    const brand = r.brands[i] ?? '';
    return (
      <View key={i} style={[styles.ingredient, n > 0 && styles.ingredientSep]}>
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
            style={[formStyles.input, styles.lineInput, styles.ingredientInput]}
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
        {searchOn && index && focus === i && !picked && line.trim().length < 2 && recentIngredients(index, 6).length ? (
          <View>
            <Text style={styles.hint}>Your recent ingredients:</Text>
            <View style={styles.chips}>
              {recentIngredients(index, 6).map((ing) => (
                <Pressable key={ing.id} style={styles.chip} onPress={() => pickIngredient(i, ing.id, ingredientName(ing), -1, false)} accessibilityRole="button" accessibilityLabel={`Use ${ingredientName(ing)}`}>
                  <Text verbatim style={styles.chipText}>{ingredientName(ing)}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {line.trim() ? (
          <View style={styles.pills}>
            {searchOn ? (
              <Pressable style={[styles.pill, !!(qty || unitLabel) && styles.pillOn]} onPress={() => setAmountOpen((o) => (o === i ? null : i))} accessibilityRole="button" accessibilityLabel={`Amount for ingredient ${i + 1}`}>
                {qty || unitLabel ? <Text verbatim style={styles.pillText}>{[qty, unitLabel].filter(Boolean).join(' ')}</Text> : <Text style={styles.pillText}>+ Amount</Text>}
              </Pressable>
            ) : null}
            <Pressable style={[styles.pill, !!brand && styles.pillOn]} onPress={() => setBrandOpen((o) => (o === i ? null : i))} accessibilityRole="button" accessibilityLabel={`Brand for ingredient ${i + 1}`}>
              {brand ? <Text verbatim style={styles.pillText} numberOfLines={1}>{brand}</Text> : <Text style={styles.pillText}>+ Brand</Text>}
            </Pressable>
          </View>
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
        {brandOpen === i ? (
          <TextInput
            value={brand}
            onChangeText={(v) => (searchOn ? typeBrand(i, v) : setBrand(i, v))}
            onFocus={() => setBrandFocus(i)}
            onBlur={() => setBrandFocus((f) => (f === i ? null : f))}
            autoFocus
            placeholder="Brand (optional)"
            placeholderTextColor={colors.faint}
            maxLength={40}
            style={[formStyles.input, styles.brandInput]}
            accessibilityLabel={`Brand for ingredient ${i + 1}`}
          />
        ) : null}
        {brandOpen === i && brandFocus === i && !searchOn ? (
          <View style={styles.chips}>
            {matchBrands(known, brand).map((b) => (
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
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Pressable hitSlop={12} onPress={() => (recipeHasText(r) || note.trim() ? done() : router.back())} accessibilityLabel="Close" style={styles.closeHit}>
          <MaterialIcons name="arrow-back" size={28} color={colors.ink} />
        </Pressable>
        <Text style={styles.topTitle}>Recipe</Text>
        <View style={styles.closeHit} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }}>
        {/* The page is not resized by the keyboard (that made it jump); iOS lifts the content above the keyboard and scrolls the box you tap into view. */}
        <ScrollView ref={scrollRef} automaticallyAdjustKeyboardInsets contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled" keyboardDismissMode="none" onScrollEndDrag={closeKeyboard}>
          {recover && page === 0 ? (
            <View style={styles.recover}>
              <Text style={styles.recoverText}>You have an unfinished recipe saved on this phone.</Text>
              <View style={styles.recoverRow}>
                <Pressable style={styles.recoverBtn} accessibilityRole="button" onPress={() => { recovered.current = true; setR(fixSections(recover.r)); setNote(recover.note); setMode(recover.mode); setRecover(null); }}>
                  <Text style={styles.recoverBtnText}>Continue it</Text>
                </Pressable>
                <Pressable style={styles.recoverBtnOff} accessibilityRole="button" onPress={() => { clearRecipeWip(); setRecover(null); }}>
                  <Text style={styles.recoverBtnText}>Start fresh</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {page === 0 ? <View style={styles.two}>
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
           </View> : null}

          {page === 1 ? (<>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { marginTop: 0, marginBottom: 0 }]}>INGREDIENTS</Text>
            {sections[0]?.title === null ? (
              <Pressable hitSlop={8} onPress={() => setGroup(0, ' ')} accessibilityRole="button" accessibilityLabel="Give this list a title">
                <Text style={styles.titleLink}>+ Title this list</Text>
              </Pressable>
            ) : null}
          </View>
          {writing ? (
            <View>
              <TextInput value={note} onChangeText={(v) => { setNote(v); setFixLine(null); }} onSelectionChange={(e) => setCursor(e.nativeEvent.selection.start)} placeholder={'Type it like a note, one per line:\n2 cups flour\n500 g chicken breast\n1 tbsp oil (Afia)\nFor the sauce:\n3 tomatoes'} placeholderTextColor={colors.faint} multiline maxLength={4000} style={[formStyles.input, styles.noteInput]} accessibilityLabel="Ingredients, written like a note" />
              <Text style={styles.hint}>A line ending with a colon starts a section, like “For the sauce:”. Put a brand in brackets. Write “Method:” above your steps.</Text>
              {index && (note === '' || note.endsWith('\n')) && recentIngredients(index).length ? (
                <View style={styles.liveBox}>
                  <Text style={styles.hint}>Your recent ingredients:</Text>
                  <View style={styles.chips}>
                    {recentIngredients(index).map((ing) => (
                      <Pressable key={ing.id} style={styles.chip} onPress={() => { track('ingredient_selected', { id: ing.id, type: 'ingredient', props: { rank: -1, fuzzy: false, ms: 0 } }); setNote((n) => n + ingredientName(ing)); }}>
                        <Text style={styles.chipText}>{ingredientName(ing)}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
              {(() => {
                // Suggestions for the line being typed: tap one to use it. Only when the words are not already an exact match.
                const lineNo = note.slice(0, cursor).split('\n').length - 1;
                const cur = items.find((i) => i.line === lineNo);
                if (!cur || cur.ingredientId || !index) return null;
                const hits = searchIngredients(index, cur.text, 5);
                if (!hits.length) return null;
                return (
                  <View style={styles.liveBox}>
                    <Text style={styles.hint}>{`Did you mean, for “${cur.text}”:`}</Text>
                    <View style={styles.chips}>
                      {hits.map((h) => (
                        <Pressable key={h.ingredient.id} style={styles.chip} onPress={() => { track('ingredient_selected', { id: h.ingredient.id, type: 'ingredient', props: { rank: h.rank, fuzzy: h.fuzzy, ms: 0 } }); fixItem(cur, { text: ingredientName(h.ingredient) }); }}>
                          <Text style={styles.chipText}>{ingredientName(h.ingredient)}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                );
              })()}
              {items.length ? (
                <Text style={styles.summary}>{`We understood ${items.length} ingredient${items.length === 1 ? '' : 's'}${new Set(items.filter((i) => i.section).map((i) => i.section)).size ? ` in ${new Set(items.filter((i) => i.section).map((i) => i.section)).size + (items[0].section ? 0 : 1)} sections` : ''}. Tap one to fix it.`}</Text>
              ) : null}
              {noteSteps(note).length ? <Text style={styles.summary}>{`Steps found: ${noteSteps(note).length}. They go to the Steps page.`}</Text> : null}
              {items.map((it) => {
                const u = it.unitId ? index?.units.get(it.unitId) : undefined;
                const sure = !!it.ingredientId;
                const open = fixLine === it.line;
                return (
                  <View key={it.line}>
                    {it.section ? <Text style={styles.noteSection}>{it.section}</Text> : null}
                    <Pressable onPress={() => { setFixLine(open ? null : it.line); setFixBrand(''); }} accessibilityRole="button" style={[styles.noteChip, sure ? styles.noteChipOn : styles.noteChipOff]}>
                      <MaterialIcons name={sure ? 'check-circle' : 'help-outline'} size={16} color={sure ? colors.teal : colors.muted} />
                      <Text style={styles.chipText} numberOfLines={2}>{[it.qty, u ? unitName(u) : '', it.text, it.brand ? `· ${it.brand}` : ''].filter(Boolean).join(' ')}</Text>
                    </Pressable>
                    {!sure && !open && index ? (
                      <View style={styles.chips}>
                        {searchIngredients(index, it.text, 3).map((h) => (
                          <Pressable key={h.ingredient.id} style={styles.chip} onPress={() => { track('ingredient_selected', { id: h.ingredient.id, type: 'ingredient', props: { rank: h.rank, fuzzy: h.fuzzy, ms: 0 } }); fixItem(it, { text: ingredientName(h.ingredient) }); }}>
                            <Text style={styles.chipText}>{ingredientName(h.ingredient)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                    {open && index ? (
                      <View style={styles.fix}>
                        <Text style={styles.hint}>{sure ? 'Wrong ingredient? Pick the right one:' : 'Not in our list yet. Keep it as typed, or pick one:'}</Text>
                        <View style={styles.chips}>
                          {searchIngredients(index, it.text, 5).map((h) => (
                            <Pressable key={h.ingredient.id} style={styles.chip} onPress={() => { track('ingredient_selected', { id: h.ingredient.id, type: 'ingredient', props: { rank: h.rank, fuzzy: h.fuzzy, ms: 0 } }); fixItem(it, { text: ingredientName(h.ingredient) }); }}>
                              <Text style={styles.chipText}>{ingredientName(h.ingredient)}</Text>
                            </Pressable>
                          ))}
                        </View>
                        <TextInput value={fixBrand} onChangeText={setFixBrand} placeholder={it.brand ? `Brand: ${it.brand}` : 'Brand (optional)'} placeholderTextColor={colors.faint} maxLength={40} style={[formStyles.input, styles.brandInput]} accessibilityLabel="Brand" />
                        <View style={styles.chips}>
                          {searchBrands(index, fixBrand, 4).map((b) => (
                            <Pressable key={b.id} style={styles.chip} onPress={() => { track('brand_selected', { id: b.id, type: 'brand' }); fixItem(it, { brand: brandName(b) }); }}>
                              <Text style={styles.chipText}>{brandName(b)}</Text>
                            </Pressable>
                          ))}
                          {fixBrand.trim() ? (
                            <Pressable style={styles.chip} onPress={() => fixItem(it, { brand: fixBrand.trim() })}>
                              <Text style={styles.chipText}>{`Use “${fixBrand.trim()}”`}</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                    ) : null}
                  </View>
                );
              })}
              <Pressable style={styles.add} onPress={toRows} accessibilityRole="button">
                <MaterialIcons name="view-list" size={20} color={colors.teal} />
                <Text style={styles.addText}>Edit as rows</Text>
              </Pressable>
            </View>
          ) : null}
          {searchOn && index && mode === 'rows' ? (
            <Pressable style={styles.add} onPress={toWrite} accessibilityRole="button">
              <MaterialIcons name="edit-note" size={20} color={colors.teal} />
              <Text style={styles.addText}>Write as a note</Text>
            </Pressable>
          ) : null}
          {!writing ? sections.map((sec) => {
            const body = (
              <>
                <View style={styles.card}>{sec.items.map((i, n) => renderIngredient(i, n))}</View>
                <Pressable style={styles.add} onPress={() => addAfter(sec.items[sec.items.length - 1])} accessibilityRole="button">
                  <MaterialIcons name="add" size={20} color={colors.teal} />
                  <Text style={styles.addText}>Add ingredient</Text>
                </Pressable>
              </>
            );
            if (sec.title === null) return <View key={sec.items[0]} style={styles.section}>{body}</View>;
            const t = sec.title;
            return (
              <View key={sec.items[0]} style={styles.section}>
                <View style={styles.sectionHead}>
                  <MaterialIcons name="segment" size={18} color={colors.teal} />
                  <TextInput value={r.groups[t] === ' ' ? '' : r.groups[t]} onChangeText={(v) => setGroup(t, v === '' ? ' ' : v)} autoFocus={r.groups[t] === ' '} placeholder="Section title, e.g. For the sauce" placeholderTextColor={colors.faint} maxLength={50} style={[formStyles.input, styles.sectionInput]} accessibilityLabel={`Section title for ingredient ${t + 1}`} />
                  <Pressable hitSlop={8} onPress={() => removeSection(sec.items)} accessibilityLabel="Remove section">
                    <MaterialIcons name="close" size={20} color={colors.muted} />
                  </Pressable>
                </View>
                <View style={styles.sub}>{body}</View>
              </View>
            );
          }) : null}
          {!writing ? <Pressable style={styles.addSection} onPress={() => addLine('ingredients', true)} accessibilityRole="button">
            <MaterialIcons name="segment" size={20} color={colors.teal} />
            <Text style={styles.addText}>Add a section (e.g. For the sauce)</Text>
          </Pressable> : null}
          {searchOn && !writing ? (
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

          </>) : null}

          {page === 2 ? (<>
          <Text style={styles.label}>STEPS</Text>
          {r.steps.map((line, i) => (
            <View key={`${pasteRound}-${i}`} style={styles.line}>
              <View style={styles.num}>
                <Text style={styles.numText}>{i + 1}</Text>
              </View>
              <TextInput value={line} onChangeText={(v) => setStepText(i, v)} placeholder="Describe this step, or paste all your steps here" placeholderTextColor={colors.faint} multiline maxLength={8000} style={[formStyles.input, styles.lineInput]} accessibilityLabel={`Step ${i + 1}`} />
              <Pressable hitSlop={8} onPress={() => removeLine('steps', i)} accessibilityLabel="Remove step">
                <MaterialIcons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
          ))}
          <Pressable style={styles.add} onPress={() => addLine('steps')} accessibilityRole="button">
            <MaterialIcons name="add" size={20} color={colors.teal} />
            <Text style={styles.addText}>Add step</Text>
          </Pressable>

          </>) : null}

          <View style={styles.nav}>
            {page > 0 ? (
              <Pressable style={styles.navBack} accessibilityRole="button" onPress={() => go(page - 1)}>
                <Text style={styles.navBackText}>Back</Text>
              </Pressable>
            ) : null}
            <View style={{ flex: 1 }}>
              <PrimaryButton label={page < 2 ? 'Next' : 'Done'} onPress={page < 2 ? () => go(page + 1) : done} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12 },
  topTitle: { fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  navBack: { height: 52, paddingHorizontal: 22, borderRadius: 14, borderWidth: 1.5, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  navBackText: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
  closeHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -8 },
  pad: { paddingHorizontal: 18, paddingBottom: 30 },
  two: { flexDirection: 'row', gap: 12 },
  label: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: colors.muted, marginTop: 18, marginBottom: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  lineInput: { flex: 1 },
  ingredient: { paddingVertical: 8 },
  ingredientSep: { borderTopWidth: 1, borderTopColor: colors.line },
  ingredientInput: { fontSize: 16 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 8 },
  titleLink: { fontFamily: fonts.bold, fontSize: 13, color: colors.teal },
  section: { marginBottom: 10 },
  // A section: its title bar, then its ingredients indented under a teal rule so it reads as a sub-list.
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6, marginTop: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: 'rgba(0,194,168,0.10)' },
  sub: { marginLeft: 10, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: colors.teal, borderRadius: 2 },
  sectionInput: { flex: 1, fontFamily: fonts.extraBold, fontSize: 16, borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 4 },
  card: { borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.white, paddingHorizontal: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  pill: { paddingHorizontal: 10, height: 26, borderRadius: 13, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', maxWidth: 220 },
  pillOn: { backgroundColor: colors.lightBlue, borderColor: colors.lightBlue },
  pillText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.ink },
  addSection: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: colors.line, borderStyle: 'dashed', borderRadius: 14, paddingVertical: 11, marginTop: 6, marginBottom: 4 },
  brandInput: { marginTop: 4, fontSize: 14, paddingVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: colors.lightBlue, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.teal },
  chipHint: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  hint: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted, marginTop: 4 },
  amountLink: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 4 },
  amount: { marginBottom: 6 },
  qtyInput: { fontSize: 14, paddingVertical: 8, marginBottom: 6, maxWidth: 140 },
  liveBox: { marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(0,194,168,0.10)' },
  recover: { backgroundColor: 'rgba(0,194,168,0.12)', borderRadius: 14, padding: 12, marginBottom: 10 },
  recoverText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.ink },
  recoverRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  recoverBtn: { backgroundColor: colors.teal, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  recoverBtnOff: { borderWidth: 1.5, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.white },
  recoverBtnText: { fontFamily: fonts.extraBold, fontSize: 13, color: colors.navy },
  noteInput: { minHeight: 150, textAlignVertical: 'top' },
  summary: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink, marginTop: 10, marginBottom: 4 },
  noteSection: { fontFamily: fonts.extraBold, fontSize: 14, color: colors.teal, marginTop: 10, marginBottom: 4 },
  noteChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, marginTop: 6, maxWidth: '100%' },
  noteChipOn: { backgroundColor: 'rgba(0,194,168,0.14)' },
  noteChipOff: { borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white },
  fix: { borderWidth: 1.5, borderColor: colors.line, borderRadius: 12, padding: 10, marginTop: 6, backgroundColor: colors.white },
  pasteInput: { minHeight: 110, textAlignVertical: 'top' },
  chipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink },
  num: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' },
  numText: { fontFamily: fonts.bold, fontSize: 12, color: colors.white },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  addText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
});
