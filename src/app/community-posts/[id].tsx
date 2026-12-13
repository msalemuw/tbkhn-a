import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FlipIcon } from '@/components/flip-icon';
import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { type CommunityPost, fetchCommunityPostsByLikes } from '@/lib/community';
import { mediaUrl, personName } from '@/lib/posts';

// "Posting" on a community page: its members' signature posts, the most liked first.
export default function CommunityPosts() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - 44 - 8) / 2);
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetchCommunityPostsByLikes(id).then(setPosts, () => setFailed(true));
  }, [id]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.head}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <FlipIcon name="arrow-back" size={28} color={colors.ink} />
        </Pressable>
        <View>
          <Text style={styles.title}>Posting</Text>
          <Text style={styles.sub}>Most liked first</Text>
        </View>
      </View>
      {failed ? (
        <Text style={styles.empty}>We couldn’t load the posts. Check your connection and try again.</Text>
      ) : posts === null ? (
        <ActivityIndicator color={colors.teal} style={{ marginTop: 20 }} />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 8 }}
          contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 30, paddingTop: 12, gap: 8 }}
          ListEmptyComponent={<Text style={styles.empty}>No posts yet.</Text>}
          renderItem={({ item, index }) => {
            const uri = mediaUrl(item.media_path);
            return (
              <Pressable
                style={[styles.cell, { width: tile, height: tile }]}
                onPress={() => router.push({ pathname: '/post/[id]', params: { id: item.id, by: item.author_id } })}
                accessibilityRole="button"
                accessibilityLabel={`${item.caption ?? 'Signature dish'} by ${personName(item.author)}, ${item.likes} likes`}>
                {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text verbatim style={styles.cellText} numberOfLines={5}>{item.caption}</Text>}
                <View style={styles.badge}>
                  <MaterialIcons name="favorite" size={13} color={colors.white} />
                  <Text verbatim style={styles.badgeText}>{item.likes}</Text>
                </View>
                {index < 3 && item.likes > 0 ? (
                  <View style={styles.rank}>
                    <Text verbatim style={styles.rankText}>#{index + 1}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 16 },
  title: { fontFamily: fonts.extraBold, fontSize: 22, color: colors.ink },
  sub: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted },
  empty: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.muted, textAlign: 'center', padding: 22 },
  cell: { borderRadius: 14, overflow: 'hidden', backgroundColor: colors.lightBlue, justifyContent: 'center', padding: 8 },
  cellText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink },
  badge: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(40,48,58,.65)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  badgeText: { fontFamily: fonts.extraBold, fontSize: 12.5, color: colors.white },
  rank: { position: 'absolute', right: 8, top: 8, backgroundColor: colors.teal, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  rankText: { fontFamily: fonts.extraBold, fontSize: 12.5, color: colors.navy },
});
