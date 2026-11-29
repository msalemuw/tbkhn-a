import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { timeLeft, useCompetition } from '@/lib/competition';
import { t } from '@/lib/i18n';

/** The Menu tab in competition mode: the countdown, total likes and the communities' table, so members keep checking who is winning. */
export function CompetitionView({ emptyMessage }: { emptyMessage: string }) {
  const { comp, rows, refreshing, refresh } = useCompetition();
  if (comp === undefined) return null;
  if (!comp) {
    return (
      <View style={styles.empty}>
        <MaterialIcons name="emoji-events" size={44} color={ui.deepTeal} />
        <Text style={styles.emptyTitle}>{t('Competition coming soon')}</Text>
        <Text style={styles.emptyText}>{emptyMessage}</Text>
      </View>
    );
  }
  const running = comp.state === 'running';
  const upcoming = comp.state === 'upcoming';
  const clock = upcoming ? t('Starts in {time}', { time: timeLeft(comp.starts_at) }) : running ? t('{time} left', { time: timeLeft(comp.ends_at) }) : t('Final result');
  const top = rows[0];
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={ui.deepTeal} />}>
      <View style={styles.hero}>
        <MaterialIcons name="emoji-events" size={30} color={colors.yellow} />
        <Text style={styles.heroName}>{comp.name}</Text>
        <View style={styles.clock}>
          <Text style={styles.clockText}>{clock}</Text>
        </View>
        {!upcoming ? (
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={styles.statNum}>{comp.likes}</Text>
              <Text style={styles.statLabel}>{t('likes so far')}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statNum}>{comp.communities_scoring}</Text>
              <Text style={styles.statLabel}>{t('communities scoring')}</Text>
            </View>
          </View>
        ) : null}
      </View>
      <Text style={styles.rule}>
        {comp.score_mode === 'best_post'
          ? t('A community scores the likes of its best signature dish posted during the competition.')
          : t('A community scores every like on signature dishes posted during the competition, given during the competition.')}
      </Text>
      {upcoming ? (
        <Text style={styles.emptyText}>{t('Post your signature dish once it starts, and ask your community to like it.')}</Text>
      ) : rows.length === 0 ? (
        <Text style={styles.emptyText}>{t('No likes yet. Be the first: post a signature dish and share it.')}</Text>
      ) : (
        <View style={styles.table}>
          {rows.map((r) => (
            <Pressable
              key={r.community_id}
              style={styles.row}
              onPress={() => router.push({ pathname: '/community/[id]', params: { id: r.community_id } })}
              accessibilityRole="button"
              accessibilityLabel={`${r.rank}. ${r.community_name}, ${r.score}`}>
              <View style={[styles.rank, r.rank === 1 && styles.rankFirst]}>
                <Text style={[styles.rankText, r.rank === 1 && { color: colors.navy }]}>{r.rank}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>{r.community_name}</Text>
                <Text style={styles.meta} numberOfLines={1}>{t('{n} posts', { n: r.posts })}</Text>
              </View>
              <Text style={styles.score}>{r.score}</Text>
              <MaterialIcons name="favorite" size={16} color={colors.teal} />
            </Pressable>
          ))}
        </View>
      )}
      {!upcoming && top && !running ? <Text style={styles.winner}>{t('{name} wins', { name: top.community_name })}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  hero: { backgroundColor: colors.navy, borderRadius: 20, padding: 18, alignItems: 'center', gap: 8 },
  heroName: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, color: colors.white, textAlign: 'center' },
  clock: { backgroundColor: colors.yellow, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 12 },
  clockText: { fontFamily: fonts.extraBold, fontSize: 13.5, color: colors.navy },
  stats: { flexDirection: 'row', gap: 28, marginTop: 6 },
  stat: { alignItems: 'center' },
  statNum: { fontFamily: fonts.extraBold, fontSize: 24, color: colors.white },
  statLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.lightBlue },
  rule: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, textAlign: 'center' },
  table: { backgroundColor: ui.card, borderRadius: 16, borderWidth: 1, borderColor: ui.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.border },
  rank: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lightBlue },
  rankFirst: { backgroundColor: colors.yellow },
  rankText: { fontFamily: fonts.extraBold, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.extraBold, fontSize: 15.5, color: ui.deep },
  meta: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted },
  score: { fontFamily: fonts.extraBold, fontSize: 18, color: ui.deep },
  winner: { fontFamily: fonts.serif, fontSize: 24, color: ui.deep, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { fontFamily: fonts.serif, fontSize: 30, color: ui.deep, textAlign: 'center' },
  emptyText: { fontFamily: fonts.medium, fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 22 },
});
