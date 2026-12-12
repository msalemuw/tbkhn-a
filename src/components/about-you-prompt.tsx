import AsyncStorage from '@react-native-async-storage/async-storage';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { useSession } from '@/lib/session';
import { Pressable } from '@/components/pressable';

const HIDE_KEY = 'about_prompt_hidden_until';
const HIDE_DAYS = 7;

/** A small, closable card for members who have not seen the optional About you questions. Closing it hides it for 7 days. */
export function AboutYouPrompt() {
  const { profile } = useSession();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(HIDE_KEY).then((v) => setHidden((Number(v) || 0) > Date.now()), () => setHidden(false));
  }, []);
  const hide = useCallback(() => {
    setHidden(true);
    AsyncStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 24 * 60 * 60 * 1000)).catch(() => {});
  }, []);
  if (!profile?.username || !profile.area || (profile.about_done_at && profile.tastes_done_at) || hidden) return null;
  return (
    <Pressable style={styles.bar} onPress={() => router.push(profile.tastes_done_at ? '/edit-profile' : profile.about_done_at ? '/food-taste' : '/food-taste?next=about')} accessibilityRole="button" accessibilityLabel="Complete your profile. Optional questions.">
      <View style={styles.icon}>
        <MaterialIcons name="person-outline" size={22} color={colors.navy} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Complete your profile</Text>
        <Text style={styles.sub}>{profile.tastes_done_at ? 'Four optional questions so your feed fits you better.' : 'Pick the foods you love. It takes a few seconds.'}</Text>
      </View>
      <Pressable style={styles.close} onPress={hide} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
        <MaterialIcons name="close" size={20} color={colors.navy} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.lightBlue, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, marginHorizontal: 16, marginVertical: 8 },
  close: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  title: { fontFamily: fonts.extraBold, fontSize: 14.5, color: colors.navy },
  sub: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.navy },
});
