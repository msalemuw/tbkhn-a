import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader, PrimaryButton } from '@/components/form';
import { Text } from '@/components/text';
import { FOOD_PHOTOS } from '@/constants/food-photos';
import { colors, fonts } from '@/constants/theme';
import { Alert } from '@/lib/alert';
import { useSession } from '@/lib/session';
import { fetchMyTastes, fetchTastes, MAX_TASTES, MIN_TASTES, saveTastes, type Taste } from '@/lib/tastes';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';

/** "What do you love to eat?": optional. Opened from Complete your profile (then Edit profile follows if the About you questions are still open) and from Edit profile. */
export default function FoodTaste() {
  const { session, refreshProfile } = useSession();
  const me = session?.user.id;
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [list, setList] = useState<Taste[] | null>(null);
  const [before, setBefore] = useState<string[]>([]);
  const [picks, setPicks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!me) return;
    Promise.all([fetchTastes(), fetchMyTastes(me)]).then(
      ([l, mine]) => {
        setList(l);
        setBefore(mine);
        setPicks(mine);
      },
      () => setFailed(true),
    );
  }, [me]);

  function toggle(key: string) {
    setPicks((p) => (p.includes(key) ? p.filter((k) => k !== key) : p.length >= MAX_TASTES ? p : [...p, key]));
  }

  function leave() {
    if (next === 'about') router.replace('/edit-profile');
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  async function finish(chosen: string[]) {
    if (!me || busy) return;
    setBusy(true);
    try {
      await saveTastes(me, chosen, before);
      track('tastes_saved', { value: String(chosen.length) });
      await refreshProfile();
      leave();
    } catch {
      setBusy(false);
      Alert.alert('We couldn’t save your choices', 'Check your connection and try again.');
    }
  }

  const enough = picks.length >= MIN_TASTES;
  return (
    <SafeAreaView style={styles.screen}>
      <BackHeader />
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title}>What do you love to eat?</Text>
        <Text style={styles.sub}>{`Optional. Pick at least ${MIN_TASTES} foods you love. You can change this any time in Edit profile.`}</Text>
        {list === null ? (
          failed ? (
            <Text style={styles.sub}>We couldn’t load the list. Check your connection and try again.</Text>
          ) : (
            <ActivityIndicator color={colors.teal} style={{ marginTop: 30 }} />
          )
        ) : (
          <View style={styles.grid}>
            {list.map((t) => {
              const on = picks.includes(t.key);
              return (
                <Pressable key={t.key} style={[styles.tile, on && styles.tileOn]} onPress={() => toggle(t.key)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={t.label}>
                  {FOOD_PHOTOS[t.key] ? <Image source={FOOD_PHOTOS[t.key]} style={styles.photo} contentFit="cover" accessibilityIgnoresInvertColors /> : <Text verbatim style={styles.emoji}>{t.emoji}</Text>}
                  {on ? (
                    <View style={styles.tick}>
                      <MaterialIcons name="check" size={16} color={colors.navy} />
                    </View>
                  ) : null}
                  <Text verbatim style={styles.label} numberOfLines={2}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
      <View style={styles.footer}>
        <Text style={styles.count}>{`${picks.length} selected`}</Text>
        <PrimaryButton label={enough ? 'Save' : picks.length ? `Pick ${MIN_TASTES - picks.length} more` : 'Save'} disabled={!enough || list === null} busy={busy} onPress={() => finish(picks)} style={{ alignSelf: 'stretch' }} />
        <Pressable onPress={() => finish(before)} disabled={busy || list === null} hitSlop={10} accessibilityRole="button" style={styles.skip}>
          <Text style={styles.skipText}>{before.length ? 'Keep my choices' : 'Skip for now'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { paddingHorizontal: 22, paddingBottom: 24 },
  title: { fontFamily: fonts.extraBold, fontSize: 26, color: colors.ink, marginTop: 4 },
  sub: { fontFamily: fonts.semiBold, fontSize: 14, lineHeight: 20, color: colors.muted, marginTop: 6, marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, alignItems: 'center', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.line, borderRadius: 16, overflow: 'hidden' },
  tileOn: { borderColor: colors.teal, backgroundColor: colors.cream },
  photo: { width: '100%', aspectRatio: 1 },
  tick: { position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 13, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 40, paddingVertical: 30 },
  label: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink, textAlign: 'center', paddingVertical: 10, paddingHorizontal: 6 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 10, borderTopWidth: 1, borderTopColor: colors.line, gap: 8 },
  count: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.muted, textAlign: 'center' },
  skip: { alignItems: 'center', paddingVertical: 6 },
  skipText: { fontFamily: fonts.bold, fontSize: 14, color: colors.muted },
});
