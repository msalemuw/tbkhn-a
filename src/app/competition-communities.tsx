import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { BackHeader } from '@/components/form';
import { Text, TextInput } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { asPerson, openWinningPost, type CommunityTop, fetchCommunityTops } from '@/lib/competition';
import { t } from '@/lib/i18n';
import { personName } from '@/lib/posts';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';

// Rankings per community: every community in the competition, best first, each with its top 3 members. Search by community name.
export default function CompetitionCommunities() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [q, setQ] = useState('');
  const [list, setList] = useState<CommunityTop[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // A short pause after typing, so one search is one request (and one click event).
  useEffect(() => {
    if (!id) return;
    let live = true;
    const timer = setTimeout(() => {
      fetchCommunityTops(id, q, 0).then(
        (rows) => {
          if (!live) return;
          setList(rows);
          setMore(rows.length === 20);
          if (q.trim()) track('search', { value: q.trim().toLowerCase().slice(0, 60), type: 'competition_community' });
        },
        () => live && setList([]),
      );
    }, q ? 350 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [id, q]);

  const loadMore = () => {
    if (!id || !list || !more || loadingMore) return;
    setLoadingMore(true);
    fetchCommunityTops(id, q, list.length).then(
      (rows) => { setList((cur) => [...(cur ?? []), ...rows]); setMore(rows.length === 20); setLoadingMore(false); },
      () => setLoadingMore(false),
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <BackHeader title={t('Rankings per community')} />
      {name ? <Text verbatim style={styles.sub}>{name}</Text> : null}
      <View style={styles.search}>
        <MaterialIcons name="search" size={20} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={t('Search communities')} style={styles.input} autoCorrect={false} returnKeyType="search" maxLength={60} />
      </View>
      {list === null ? (
        <ActivityIndicator color={colors.teal} style={{ marginTop: 30 }} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.community_id}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={<Text style={styles.empty}>{q.trim() ? t('No community matches your search.') : t('No likes yet. Communities appear here as soon as they get a like.')}</Text>}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.teal} /> : null}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Pressable
                style={styles.head}
                onPress={() => router.push({ pathname: '/community/[id]', params: { id: item.community_id } })}
                accessibilityRole="button"
                accessibilityLabel={item.community_name}>
                <View style={[styles.rank, item.rank === 1 && styles.rankFirst]}>
                  <Text style={styles.rankText}>{item.rank ?? '–'}</Text>
                </View>
                <Text verbatim style={styles.cname} numberOfLines={1}>{item.community_name}</Text>
                <Text style={styles.score}>{item.score}</Text>
                <MaterialIcons name="favorite" size={16} color={colors.teal} />
              </Pressable>
              {item.top.length === 0 ? (
                <Text style={styles.none}>{t('No likes yet in this community.')}</Text>
              ) : (
                item.top.map((m) => (
                  <Pressable
                    key={m.user_id}
                    style={styles.member}
                    onPress={() => openWinningPost(m, item.top)}
                    accessibilityRole="button"
                    accessibilityLabel={`${m.rank}. ${personName(asPerson(m))}, ${m.score}`}>
                    <Text style={styles.mrank}>{m.rank}</Text>
                    <Avatar person={asPerson(m)} size={30} />
                    <Text verbatim style={styles.mname} numberOfLines={1}>{personName(asPerson(m))}</Text>
                    <Text style={styles.mscore}>{m.score}</Text>
                  </Pressable>
                ))
              )}
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ui.page },
  sub: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.muted, paddingHorizontal: 22, marginTop: -4 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 12, height: 46, borderRadius: 14, backgroundColor: ui.card, borderWidth: 1, borderColor: ui.border },
  input: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: ui.deep },
  card: { backgroundColor: ui.card, borderRadius: 16, borderWidth: 1, borderColor: ui.border, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: colors.lightBlue },
  rank: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  rankFirst: { backgroundColor: colors.yellow },
  rankText: { fontFamily: fonts.extraBold, fontSize: 13, color: colors.navy },
  cname: { flex: 1, fontFamily: fonts.extraBold, fontSize: 15.5, color: ui.deep },
  score: { fontFamily: fonts.extraBold, fontSize: 16, color: ui.deep },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12 },
  mrank: { width: 18, fontFamily: fonts.extraBold, fontSize: 13, color: colors.muted, textAlign: 'center' },
  mname: { flex: 1, fontFamily: fonts.semiBold, fontSize: 14.5, color: ui.deep },
  mscore: { fontFamily: fonts.extraBold, fontSize: 14.5, color: ui.deep },
  none: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, padding: 14 },
  empty: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.muted, textAlign: 'center', padding: 32 },
});
