import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';

import { Avatar } from '@/components/avatar';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { asPerson, type Competition, timeLeft, type TopMember, useCompetition } from '@/lib/competition';
import { t } from '@/lib/i18n';
import { fetchMyCommunities, personName } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { track } from '@/lib/track';

/** The Menu tab in competition mode: countdown, sponsor banner, my community's rank, the top 3 members, and Rankings per community. */
export function CompetitionView() {
  const { comp, rows, members, refreshing, refresh } = useCompetition();
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const [mine, setMine] = useState<string[]>([]);
  useEffect(() => {
    if (!me) return;
    fetchMyCommunities(me).then((c) => setMine(c.map((x) => x.id)), () => {});
  }, [me]);
  if (comp === undefined) return null;
  if (!comp) {
    return (
      <View style={styles.empty}>
        <MaterialIcons name="emoji-events" size={44} color={ui.deepTeal} />
        <Text style={styles.emptyTitle}>{t('Competition coming soon')}</Text>
        <Text style={styles.emptyText}>{t('The competition will be announced soon. Stay tuned!')}</Text>
      </View>
    );
  }
  const running = comp.state === 'running';
  const upcoming = comp.state === 'upcoming';
  const clock = upcoming ? t('Starts in {time}', { time: timeLeft(comp.starts_at) }) : running ? t('{time} left', { time: timeLeft(comp.ends_at) }) : t('Final result');
  // My community with the best rank (a member can belong to several).
  const myRow = rows.filter((r) => mine.includes(r.community_id)).sort((a, b) => a.rank - b.rank)[0];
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
      <Banner comp={comp} />
      <Text style={styles.rule}>
        {comp.score_mode === 'best_post'
          ? t('A member scores the likes of their best signature dish posted during the competition.')
          : t('A member scores every like on signature dishes posted during the competition, given during the competition.')}
      </Text>
      {myRow ? (
        <Pressable
          style={[styles.row, styles.mine]}
          onPress={() => router.push({ pathname: '/community/[id]', params: { id: myRow.community_id } })}
          accessibilityRole="button"
          accessibilityLabel={`${t('Your community')}: ${myRow.community_name}, ${myRow.rank}`}>
          <View style={styles.rank}><Text style={styles.rankText}>{myRow.rank}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{t('Your community')}</Text>
            <Text style={styles.meta} numberOfLines={1}>{myRow.community_name} · {t('{n} posts', { n: myRow.posts })}</Text>
          </View>
          <Text style={styles.score}>{myRow.score}</Text>
          <MaterialIcons name="favorite" size={16} color={colors.teal} />
        </Pressable>
      ) : null}
      <Text style={styles.section}>{t('Top 3 members')}</Text>
      {upcoming ? (
        <Text style={styles.emptyText}>{t('Post your signature dish once it starts, and ask your community to like it.')}</Text>
      ) : members.length === 0 ? (
        <Text style={styles.emptyText}>{t('No likes yet. Be the first: post a signature dish and share it.')}</Text>
      ) : (
        <View style={styles.table}>
          {members.map((m) => <MemberLine key={m.user_id} m={m} />)}
        </View>
      )}
      <Pressable
        style={styles.more}
        onPress={() => router.push({ pathname: '/competition-communities', params: { id: comp.id, name: comp.name } })}
        accessibilityRole="button">
        <MaterialIcons name="groups" size={20} color={colors.navy} />
        <Text style={styles.moreText}>{t('Rankings per community')}</Text>
        <MaterialIcons name="chevron-right" size={22} color={colors.navy} />
      </Pressable>
      {!upcoming && !running && members[0] ? <Text style={styles.winner}>{t('{name} wins', { name: personName(asPerson(members[0])) })}</Text> : null}
    </ScrollView>
  );
}

function MemberLine({ m }: { m: TopMember }) {
  return (
    <Pressable
      style={styles.row}
      onPress={() => router.push({ pathname: '/cook/[id]', params: { id: m.user_id } })}
      accessibilityRole="button"
      accessibilityLabel={`${m.rank}. ${personName(asPerson(m))}, ${m.community_name}, ${m.score}`}>
      <View style={[styles.rank, m.rank === 1 && styles.rankFirst]}><Text style={styles.rankText}>{m.rank}</Text></View>
      <Avatar person={asPerson(m)} size={38} />
      <View style={{ flex: 1 }}>
        <Text verbatim style={styles.name} numberOfLines={1}>{personName(asPerson(m))}</Text>
        <Text verbatim style={styles.meta} numberOfLines={1}>{m.community_name}</Text>
      </View>
      <Text style={styles.score}>{m.score}</Text>
      <MaterialIcons name="favorite" size={16} color={colors.teal} />
    </Pressable>
  );
}

/** One sponsor banner per competition, set by staff. A tap opens the sponsor's link and is counted in the click data. */
function Banner({ comp }: { comp: Competition }) {
  if (!comp.banner_sponsor || !comp.banner_text) return null;
  const url = comp.banner_url;
  const body = (
    <>
      <View style={styles.bannerMark}>
        <Text verbatim style={styles.bannerLetter}>{comp.banner_sponsor.charAt(0).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.sponsored}>{t('Sponsored')}</Text>
        <Text verbatim style={styles.name} numberOfLines={1}>{comp.banner_sponsor}</Text>
        <Text verbatim style={styles.meta} numberOfLines={2}>{comp.banner_text}</Text>
      </View>
      {url ? <MaterialIcons name="open-in-new" size={18} color={colors.navy} /> : null}
    </>
  );
  if (!url) return <View style={styles.banner}>{body}</View>;
  return (
    <Pressable
      style={styles.banner}
      onPress={() => {
        track('tap', { value: 'competition_banner', type: 'competition', id: comp.id });
        Linking.openURL(url).catch(() => {});
      }}
      accessibilityRole="link"
      accessibilityLabel={`${t('Sponsored')}: ${comp.banner_sponsor}. ${comp.banner_text}`}>
      {body}
    </Pressable>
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
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.lightBlue, borderRadius: 14, padding: 10 },
  bannerMark: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  bannerLetter: { fontFamily: fonts.extraBold, fontSize: 18, color: colors.navy },
  sponsored: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.muted },
  rule: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, textAlign: 'center' },
  section: { fontFamily: fonts.extraBold, fontSize: 17, color: ui.deep },
  table: { backgroundColor: ui.card, borderRadius: 16, borderWidth: 1, borderColor: ui.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.border },
  mine: { backgroundColor: ui.card, borderRadius: 16, borderWidth: 2, borderColor: colors.teal },
  rank: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lightBlue },
  rankFirst: { backgroundColor: colors.yellow },
  rankText: { fontFamily: fonts.extraBold, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.extraBold, fontSize: 15.5, color: ui.deep },
  meta: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted },
  score: { fontFamily: fonts.extraBold, fontSize: 18, color: ui.deep },
  more: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.yellow, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14 },
  moreText: { flex: 1, fontFamily: fonts.extraBold, fontSize: 15.5, color: colors.navy },
  winner: { fontFamily: fonts.serif, fontSize: 24, color: ui.deep, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { fontFamily: fonts.serif, fontSize: 30, color: ui.deep, textAlign: 'center' },
  emptyText: { fontFamily: fonts.medium, fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 22 },
});
