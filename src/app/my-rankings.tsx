import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader } from '@/components/form';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { fetchTitleHolders, openWinningPost, type TitleHolder } from '@/lib/competition';
import { fetchMyRanks, type MyRank } from '@/lib/rankings';
import { useSession } from '@/lib/session';

// Your place in every community you belong to, for both rankings (not only the top 3 that get a badge).
// Likes = likes on your most-liked signature post. Service = rating x picked-up orders. No score yet = not ranked yet.
export default function MyRankings() {
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const [rows, setRows] = useState<MyRank[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [titles, setTitles] = useState<TitleHolder[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!me) return;
      fetchTitleHolders().then((h) => setTitles(h.filter((x) => x.user_id === me)), () => setTitles([]));
      fetchMyRanks().then(
        (r) => {
          setRows(sortRanks(r));
          setFailed(false);
        },
        () => {
          setRows([]);
          setFailed(true);
        },
      );
    }, [me]),
  );

  return (
    <SafeAreaView style={styles.screen}>
      <BackHeader title="My rankings" />
      {rows === null ? (
        <ActivityIndicator color={colors.teal} style={{ marginTop: 30 }} />
      ) : rows.length ? (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.intro}>Where you stand in each community you joined. The top 3 in each community get a badge.</Text>
          {titles.map((h) => (
            <Pressable key={h.competition_id} style={[styles.card, styles.titleCard]} onPress={() => openWinningPost(h, titles)} accessibilityRole="button" accessibilityLabel={h.competition_name}>
              <MaterialIcons name="emoji-events" size={26} color={colors.navy} />
              <View style={{ flex: 1 }}>
                <Text style={styles.titleLabel}>Title holder</Text>
                <Text verbatim style={styles.name} numberOfLines={2}>{h.competition_name}</Text>
              </View>
              <Text style={styles.rankTop}>{h.score}</Text>
              <MaterialIcons name="favorite" size={16} color={colors.teal} />
            </Pressable>
          ))}
          {rows.map((r) => (
            <Pressable key={r.community_id} style={styles.card} onPress={() => router.push({ pathname: '/community/[id]', params: { id: r.community_id } })} accessibilityRole="button" accessibilityLabel={r.community_name}>
              <View style={styles.head}>
                <Text verbatim style={styles.name} numberOfLines={1}>{r.community_name}</Text>
                <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
              </View>
              <Line icon="favorite" label="Likes" rank={r.likes_rank} total={r.likes_total} hint="Get likes on your signature dishes to be ranked." />
              <Line icon="military-tech" label="Service" rank={r.service_rank} total={r.service_total} hint="Finish a pickup and get a review to be ranked." />
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <Text style={styles.empty}>{failed ? 'We couldn’t load your rankings. Please try again in a moment.' : 'Join a community to see where you rank.'}</Text>
      )}
    </SafeAreaView>
  );
}

/** Your area first, then the other communities from the biggest to the smallest (by name when the size is unknown). */
function sortRanks(list: MyRank[]): MyRank[] {
  return [...list].sort((a, b) => Number(b.kind === 'area') - Number(a.kind === 'area') || (b.members ?? 0) - (a.members ?? 0) || a.community_name.localeCompare(b.community_name));
}

function Line({ icon, label, rank, total, hint }: { icon: 'favorite' | 'military-tech'; label: string; rank: number | null; total: number; hint: string }) {
  const top = rank != null && rank <= 3;
  return (
    <View style={styles.line}>
      <MaterialIcons name={icon} size={16} color={ui.deepTeal} />
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      {rank != null ? (
        <Text style={[styles.rank, top && styles.rankTop]}>{`#${rank} of ${total}`}</Text>
      ) : (
        <Text style={styles.none} numberOfLines={2}>{hint}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 30, gap: 12 },
  intro: { fontFamily: fonts.semiBold, fontSize: 13.5, lineHeight: 19, color: colors.muted },
  card: { backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 8 },
  titleCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.lightBlue },
  titleLabel: { fontFamily: fonts.bold, fontSize: 11.5, color: ui.deepTeal, textTransform: 'uppercase' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontFamily: fonts.extraBold, fontSize: 16, color: colors.ink, flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink, minWidth: 76, flexShrink: 0 },
  rank: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
  rankTop: { color: ui.deepTeal, fontFamily: fonts.extraBold },
  none: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted, flex: 1 },
  empty: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.muted, textAlign: 'center', lineHeight: 21, padding: 32 },
});
