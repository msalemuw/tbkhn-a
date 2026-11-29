import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Avatar } from '@/components/avatar';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { asPerson, type Banner, type Competition, timeLeft, type TopMember, useCompetition } from '@/lib/competition';
import { t } from '@/lib/i18n';
import { fetchMyCommunities, mediaUrl, personName } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { track } from '@/lib/track';

/** The Menu tab in competition mode: countdown, sponsor banner, my community's rank, the top 3 members, and Rankings per community. */
export function CompetitionView() {
  const { comp, rows, members, refreshing, refresh } = useCompetition();
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const [mine, setMine] = useState<{ id: string; kind: string }[]>([]);
  useEffect(() => {
    if (!me) return;
    fetchMyCommunities(me).then((c) => setMine(c.map((x) => ({ id: x.id, kind: x.kind }))), () => {});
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
  // My main area if it scores, else my community with the best rank (a member can belong to several).
  const myIds = mine.map((x) => x.id);
  const myAreas = mine.filter((x) => x.kind === 'area').map((x) => x.id);
  const myRows = rows.filter((r) => myIds.includes(r.community_id)).sort((a, b) => a.rank - b.rank);
  const myRow = myRows.find((r) => myAreas.includes(r.community_id)) ?? myRows[0];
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
      <Banners comp={comp} />
      <Text style={styles.rule}>
        {comp.score_mode === 'best_post'
          ? t('A member scores the likes of their most-liked signature dish posted during the competition. A community scores its best dish.')
          : t('A member scores the likes of their most-liked signature dish posted during the competition. A community scores all the likes on its members’ dishes.')}
      </Text>
      {myRow ? (
        <Pressable
          style={[styles.row, styles.mine]}
          onPress={() => router.push({ pathname: '/community/[id]', params: { id: myRow.community_id } })}
          accessibilityRole="button"
          accessibilityLabel={`${t('Your community')}: ${myRow.community_name}, ${t('Rank {n}', { n: myRow.rank })}, ${t('{n} likes', { n: myRow.score })}`}>
          <View style={styles.rank}><Text style={styles.rankText}>{myRow.rank}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.meta} numberOfLines={1}>{t('Your community')} · {t('Rank {n}', { n: myRow.rank })}</Text>
            <Text style={styles.name} numberOfLines={1}>{myRow.community_name}</Text>
          </View>
          <Text style={styles.score}>{myRow.score}</Text>
          <Text style={styles.meta}>{t('likes')}</Text>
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

/** The competition's banners (announcements and sponsors) as a swipeable strip that moves on by itself. A view is counted once per banner per visit; a tap opens its link and is counted too. */
function Banners({ comp }: { comp: Competition }) {
  const banners = useMemo(() => comp.banners ?? [], [comp.banners]);
  const [w, setW] = useState(0);
  const [i, setI] = useState(0);
  const current = useRef(0);
  const scroller = useRef<ScrollView>(null);
  const seen = useRef(new Set<string>());
  const n = banners.length;
  useEffect(() => {
    const b = banners[i];
    if (b && !seen.current.has(b.id)) {
      seen.current.add(b.id);
      track('banner_view', { type: 'competition_banner', id: b.id });
    }
  }, [i, banners]);
  useEffect(() => {
    if (n < 2 || !w) return;
    const id = setInterval(() => {
      const next = (current.current + 1) % n;
      scroller.current?.scrollTo({ x: next * w, animated: true });
      current.current = next;
      setI(next);
    }, 6000);
    return () => clearInterval(id);
  }, [n, w]);
  if (n === 0) return null;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            const k = Math.round(e.nativeEvent.contentOffset.x / w);
            current.current = k;
            setI(k);
          }}>
          {banners.map((b) => <BannerCard key={b.id} b={b} width={w} compId={comp.id} />)}
        </ScrollView>
      ) : null}
      {n > 1 ? (
        <View style={styles.dots}>
          {banners.map((b, k) => <View key={b.id} style={[styles.dot, k === i && styles.dotOn]} />)}
        </View>
      ) : null}
    </View>
  );
}

function BannerCard({ b, width, compId }: { b: Banner; width: number; compId: string }) {
  const uri = mediaUrl(b.image_path);
  const label = b.kind === 'sponsor' ? t('Sponsored') : t('Announcement');
  const body = (
    <>
      {uri ? <Image source={{ uri }} style={{ width, height: Math.round(width / 3) }} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
      <View style={styles.bannerRow}>
        {!uri ? (
          <View style={styles.bannerMark}>
            <MaterialIcons name={b.kind === 'sponsor' ? 'storefront' : 'campaign'} size={22} color={colors.navy} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={styles.sponsored}>{label}</Text>
          <Text verbatim style={styles.name} numberOfLines={1}>{b.title}</Text>
          <Text verbatim style={styles.meta} numberOfLines={2}>{b.body}</Text>
        </View>
        {b.link_url ? <MaterialIcons name="open-in-new" size={18} color={colors.navy} /> : null}
      </View>
    </>
  );
  const box = { width };
  if (!b.link_url) return <View style={[styles.banner, box]}>{body}</View>;
  const url = b.link_url;
  return (
    <Pressable
      style={[styles.banner, box]}
      onPress={() => {
        track('tap', { value: 'competition_banner', type: 'competition_banner', id: b.id, props: { competition: compId } });
        Linking.openURL(url).catch(() => {});
      }}
      accessibilityRole="link"
      accessibilityLabel={`${label}: ${b.title}. ${b.body}`}>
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
  banner: { backgroundColor: colors.lightBlue, borderRadius: 14, overflow: 'hidden' },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.lightBlue },
  dotOn: { backgroundColor: colors.navy },
  bannerMark: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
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
