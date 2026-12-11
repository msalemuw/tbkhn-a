import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { Alert } from '@/lib/alert';
import { fmtAgo } from '@/lib/format';
import { clearPostDraft, loadPostDraft, type PostDraft } from '@/lib/post-draft';
import { clearRecipeWip } from '@/lib/recipe';
import { Pressable } from '@/components/pressable';

/** "Continue your post": shown on Home while an unfinished post is saved on this phone. Tapping opens it where it was left. */
export function PostDraftCard() {
  const [draft, setDraft] = useState<PostDraft | null>(null);
  useFocusEffect(
    useCallback(() => {
      loadPostDraft().then(setDraft, () => setDraft(null));
    }, []),
  );
  if (!draft) return null;
  const first = draft.photos[0];
  const words = draft.caption.trim();
  function discard() {
    Alert.alert('Delete this draft?', 'The photos, caption and recipe you started will be removed from this phone.', [
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          clearPostDraft();
          clearRecipeWip();
          setDraft(null);
        },
      },
      { text: 'Keep it', style: 'cancel' },
    ]);
  }
  return (
    <Pressable style={styles.bar} onPress={() => router.push('/compose/signature?draft=1')} accessibilityRole="button" accessibilityLabel="Continue your post">
      {first ? <Image source={{ uri: first.uri }} style={styles.thumb} contentFit="cover" /> : <View style={[styles.thumb, styles.noThumb]}><MaterialIcons name="edit" size={20} color={colors.navy} /></View>}
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Continue your post</Text>
        <Text verbatim style={styles.sub} numberOfLines={1}>{`${words ? words : 'Your draft'} · ${fmtAgo(draft.at)}`}</Text>
      </View>
      <Pressable style={styles.close} onPress={discard} hitSlop={10} accessibilityRole="button" accessibilityLabel="Delete draft">
        <MaterialIcons name="close" size={20} color={colors.navy} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.yellow, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, marginHorizontal: 16, marginVertical: 8 },
  thumb: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.white },
  noThumb: { alignItems: 'center', justifyContent: 'center' },
  close: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.extraBold, fontSize: 14.5, color: colors.navy },
  sub: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.navy },
});
