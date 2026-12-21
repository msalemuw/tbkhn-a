import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { BackHeader, danger, Field, formStyles, PickerSheet, PrimaryButton, SelectField, type SheetItem } from '@/components/form';
import { KeyboardAvoidingView } from '@/components/keyboard-view';
import { Pressable } from '@/components/pressable';
import { Text, TextInput } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import {
  addMyCreatorBrand,
  BRAND_WORK_KINDS,
  CREATOR_NICHES,
  CREATOR_PLATFORMS,
  type CreatorBrandWork,
  type CreatorDetails,
  fetchMyCreator,
  FOLLOWER_RANGES,
  removeMyCreatorBrand,
  saveMyCreator,
  type ShareWithBrands,
} from '@/lib/creator';
import { type Brand, brandName, loadFoodIndex, searchBrands, type FoodIndex } from '@/lib/food';
import { useSession } from '@/lib/session';
import { track } from '@/lib/track';

const labelOf = (list: readonly { key: string; label: string }[], key: string | null | undefined) => list.find((x) => x.key === key)?.label ?? 'Not set';

/** "Your creator details": optional. Follower range per platform, niche, brands you have worked with, and whether brands may be introduced to you. */
export default function CreatorDetailsScreen() {
  const { profile } = useSession();
  const isCreator = Boolean((profile as { is_creator?: boolean | null } | null)?.is_creator);
  const [data, setData] = useState<CreatorDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [ranges, setRanges] = useState<Record<string, string | null>>({});
  const [niches, setNiches] = useState<string[]>([]);
  const [share, setShare] = useState<ShareWithBrands>('unknown');
  const [brands, setBrands] = useState<CreatorBrandWork[]>([]);
  const [sheet, setSheet] = useState<{ title: string; items: SheetItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Add a brand
  const [brandText, setBrandText] = useState('');
  const [picked, setPicked] = useState<Brand | null>(null);
  const [kind, setKind] = useState('ambassador');
  const [year, setYear] = useState('');
  const [index, setIndex] = useState<FoodIndex | null>(null);
  const [brandBusy, setBrandBusy] = useState(false);
  const [brandError, setBrandError] = useState<string | null>(null);
  const opened = useRef(false);

  function apply(d: CreatorDetails) {
    setData(d);
    setRanges(d.ranges as Record<string, string | null>);
    setNiches(d.niches);
    setShare(d.share_with_brands);
    setBrands(d.brands);
  }

  useEffect(() => {
    fetchMyCreator().then(
      (d) => {
        if (d) apply(d);
        else setFailed(true);
      },
      () => setFailed(true),
    );
    loadFoodIndex().then(setIndex, () => {});
  }, []);
  useEffect(() => {
    if (data && !opened.current) {
      opened.current = true;
      track('creator_details_opened');
    }
  }, [data]);

  const hints = index && !picked ? searchBrands(index, brandText) : [];

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await saveMyCreator({ ranges, niches, share_with_brands: share });
      track('creator_details_saved', { value: share });
      setSaved(true);
    } catch {
      setError('We couldn’t save your details. Check your connection and try again.');
    }
    setBusy(false);
  }

  async function addBrand() {
    const text = (picked ? brandName(picked) : brandText).trim();
    if (!text) return;
    const y = year.trim() ? Number(year.trim()) : null;
    if (y !== null && (!Number.isInteger(y) || y < 2005 || y > new Date().getFullYear())) {
      setBrandError('Type a year like 2025, or leave it empty.');
      return;
    }
    setBrandBusy(true);
    setBrandError(null);
    try {
      await addMyCreatorBrand(text, kind, y, picked?.id ?? null);
      const d = await fetchMyCreator();
      if (d) setBrands(d.brands);
      setBrandText('');
      setPicked(null);
      setYear('');
    } catch {
      setBrandError('We couldn’t add that brand. Check your connection and try again.');
    }
    setBrandBusy(false);
  }

  async function removeBrand(id: string) {
    try {
      await removeMyCreatorBrand(id);
      setBrands((b) => b.filter((x) => x.id !== id));
    } catch {
      setBrandError('We couldn’t remove that brand. Try again.');
    }
  }

  function pickRange(platform: string, label: string) {
    setSheet({
      title: `${label} followers`,
      items: [
        { label: 'Not set', selected: !ranges[platform], onPress: () => setRanges((r) => ({ ...r, [platform]: null })) },
        ...FOLLOWER_RANGES.map((x) => ({ label: x.label, selected: ranges[platform] === x.key, onPress: () => setRanges((r) => ({ ...r, [platform]: x.key })) })),
      ],
    });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <BackHeader />
      <KeyboardAvoidingView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Your creator details</Text>
          <Text style={styles.sub}>Optional. This helps brands find the right creator. Nothing here is shown on your profile.</Text>
          {!data ? (
            failed ? (
              <Text style={styles.sub}>{isCreator ? 'We couldn’t load this. Check your connection and try again.' : 'Answer Yes to “Are you an influencer / creator?” in Edit profile and save first.'}</Text>
            ) : (
              <ActivityIndicator color={colors.teal} style={{ marginTop: 30 }} />
            )
          ) : (
            <>
              <Text style={styles.section}>FOLLOWERS (A RANGE IS ENOUGH)</Text>
              {CREATOR_PLATFORMS.map((p) => (
                <SelectField key={p.key} label={p.label.toUpperCase()} value={labelOf(FOLLOWER_RANGES, ranges[p.key])} onPress={() => pickRange(p.key, p.label)} />
              ))}
              <Text style={styles.section}>WHAT DO YOU POST ABOUT?</Text>
              <View style={styles.chips}>
                {CREATOR_NICHES.map((n) => (
                  <Chip key={n.key} label={n.label} on={niches.includes(n.key)} onPress={() => setNiches((o) => (o.includes(n.key) ? o.filter((k) => k !== n.key) : [...o, n.key]))} />
                ))}
              </View>
              <Text style={styles.section}>BRANDS YOU HAVE WORKED WITH</Text>
              {brands.map((b) => (
                <View key={b.id} style={styles.brandRow}>
                  <Text verbatim style={styles.brandName}>{`${b.brand} · ${labelOf(BRAND_WORK_KINDS, b.kind)}${b.year ? ` · ${b.year}` : ''}`}</Text>
                  <Pressable onPress={() => removeBrand(b.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${b.brand}`}>
                    <Text style={styles.remove}>Remove</Text>
                  </Pressable>
                </View>
              ))}
              <Field label="BRAND">
                <TextInput
                  value={picked ? brandName(picked) : brandText}
                  onChangeText={(x) => {
                    setPicked(null);
                    setBrandText(x);
                  }}
                  placeholder="Type the brand name"
                  placeholderTextColor={colors.faint}
                  maxLength={120}
                  style={formStyles.input}
                  accessibilityLabel="Brand"
                />
              </Field>
              {hints.length > 0 ? (
                <View style={styles.chips}>
                  {hints.map((h) => (
                    <Chip key={h.id} label={brandName(h)} on={false} onPress={() => setPicked(h)} />
                  ))}
                </View>
              ) : null}
              <View style={styles.chips}>
                {BRAND_WORK_KINDS.map((k) => (
                  <Chip key={k.key} label={k.label} on={kind === k.key} onPress={() => setKind(k.key)} />
                ))}
              </View>
              <Field label="YEAR (OPTIONAL)">
                <TextInput value={year} onChangeText={(x) => setYear(x.replace(/[^0-9]/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="2025" placeholderTextColor={colors.faint} style={formStyles.input} accessibilityLabel="Year" />
              </Field>
              {brandError ? <Text style={[formStyles.error, { backgroundColor: danger }]}>{brandError}</Text> : null}
              <PrimaryButton label="Add brand" onPress={addBrand} busy={brandBusy} disabled={!(picked || brandText.trim())} />
              <Text style={styles.section}>CAN BRANDS BE INTRODUCED TO YOU?</Text>
              <Text style={styles.sub}>If you say yes, tabkheen can share your public profile, follower range and the brands above with companies looking for creators. Your phone and email are never shared. You can change this any time.</Text>
              <View style={styles.chips}>
                <Chip label="Yes" on={share === 'yes'} onPress={() => setShare('yes')} />
                <Chip label="No" on={share === 'no'} onPress={() => setShare('no')} />
                <Chip label="Not sure yet" on={share === 'unknown'} onPress={() => setShare('unknown')} />
              </View>
              {error ? <Text style={[formStyles.error, { backgroundColor: danger }]}>{error}</Text> : null}
              {saved ? <Text style={styles.savedText}>Your details are saved</Text> : null}
              <PrimaryButton label="Save" onPress={save} busy={busy} style={{ marginTop: 8 }} />
              <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={styles.done} accessibilityRole="button">
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <PickerSheet title={sheet?.title ?? ''} items={sheet?.items ?? null} onClose={() => setSheet(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { padding: 22, gap: 12, paddingBottom: 40 },
  title: { fontFamily: fonts.extraBold, fontSize: 26, color: colors.ink },
  sub: { fontFamily: fonts.semiBold, fontSize: 14, lineHeight: 20, color: colors.muted },
  section: { fontFamily: fonts.extraBold, fontSize: 12, letterSpacing: 1, color: colors.muted, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderWidth: 1.5, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: colors.white },
  brandName: { flex: 1, fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
  remove: { fontFamily: fonts.bold, fontSize: 13, color: colors.muted },
  savedText: { fontFamily: fonts.bold, fontSize: 14, color: colors.teal, textAlign: 'center' },
  done: { alignItems: 'center', paddingVertical: 8 },
  doneText: { fontFamily: fonts.bold, fontSize: 14, color: colors.muted },
});
