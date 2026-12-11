import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Avatar } from '@/components/avatar';
import { Text } from '@/components/text';
import { colors, fonts, ui } from '@/constants/theme';
import { asPerson, type Banner, type Competition, type CompetitionListItem, openCompetitionRanking, openWinningPost, type TitleHolder, daysLeft, durationText, timeLeft, type TopMember, useCompetition } from '@/lib/competition';
import { t } from '@/lib/i18n';
import { mediaUrl, personName } from '@/lib/posts';
import { useImpression } from '@/lib/impressions';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';

/** The Menu tab in competition mode: countdown, sponsor banner, the top 3 members, and Rankings per community. */
export function CompetitionView() {
  const { comp, members, list, holders, appTop, refreshing, refresh } = useCompetition();
  if (comp === undefined) return null;
  if (!comp) {
    return (
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={ui.deepTeal} />}>
        <View style={styles.emptyInline}>
          <MaterialIcons name="emoji-events" size={44} color={ui.deepTeal} />
          <Text style={styles.emptyTitle}>{t('Top 3 in tabkheen A')}</Text>
        </View>
        {appTop.length === 0 ? (
          <Text style={styles.emptyText}>{t('No likes yet. Be the first: post a signature dish and share it.')}</Text>
        ) : (
          <View style={styles.table}>
            {appTop.slice(0, 3).map((m) => <MemberLine key={m.user_id} m={m} all={appTop} />)}
          </View>
        )}
        <Lists nextUp={list.filter((c) => c.state === 'upcoming').sort((a, b) => a.starts_at.localeCompare(b.starts_at))} old={list.filter((c) => c.state === 'ended')} holders={holders} />
      </ScrollView>
    );
  }
  const running = comp.state === 'running';
  // Other competitions: the ones still to come, and the ones that are over (the one shown above is left out).
  const nextUp = list.filter((c) => c.state === 'upcoming' && c.id !== comp.id).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const old = list.filter((c) => c.state === 'ended' && c.id !== comp.id);
  const upcoming = comp.state === 'upcoming';
  const clock = upcoming ? t('Starts in {time}', { time: timeLeft(comp.starts_at) }) : t('Final result');
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={ui.deepTeal} />}>
      <View style={styles.hero}>
        <MaterialIcons name="emoji-events" size={30} color={colors.yellow} />
        <Text style={styles.heroName}>{comp.name}</Text>
        {!running ? (
          <View style={styles.clock}>
            <Text style={styles.clockText}>{clock}</Text>
          </View>
        ) : null}
        <View style={styles.stats}>
          {running ? (
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: colors.yellow }]}>{daysLeft(comp.ends_at)}</Text>
              <Text style={styles.statLabel}>{daysLeft(comp.ends_at) === 1 ? t('day left') : t('days left')}</Text>
            </View>
          ) : null}
          {!upcoming ? (
            <View style={styles.stat}>
              <Text style={styles.statNum}>{comp.communities_scoring}</Text>
              <Text style={styles.statLabel}>{t('communities competing')}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <Banners comp={comp} />
      <Text style={styles.rule} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('The competitor with the most likes during the competition period wins.')}</Text>
      <Text style={styles.section}>{upcoming ? t('Top 3 in tabkheen A') : t('Top 3 members')}</Text>
      {upcoming ? (
        appTop.length === 0 ? (
          <Text style={styles.emptyText}>{t('Post your signature dish once it starts, and ask your community to like it.')}</Text>
        ) : (
          <View style={styles.table}>
            {appTop.slice(0, 3).map((m) => <MemberLine key={m.user_id} m={m} all={appTop} />)}
          </View>
        )
      ) : members.length === 0 ? (
        <Text style={styles.emptyText}>{t('No likes yet. Be the first: post a signature dish and share it.')}</Text>
      ) : (
        <View style={styles.table}>
          {members.map((m) => <MemberLine key={m.user_id} m={m} all={members} compId={comp.id} />)}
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
      <Pressable style={styles.more} onPress={() => router.push({ pathname: '/competition-rules', params: { id: comp.id } })} accessibilityRole="button">
        <MaterialIcons name="gavel" size={20} color={colors.navy} />
        <Text style={styles.moreText}>{t('Competition rules')}</Text>
        <MaterialIcons name="chevron-right" size={22} color={colors.navy} />
      </Pressable>
      {!upcoming && !running && members[0] ? <Text style={styles.winner}>{t('{name} wins', { name: personName(asPerson(members[0])) })}</Text> : null}
      <Lists nextUp={nextUp} old={old} holders={holders} />
    </ScrollView>
  );
}

function Lists({ nextUp, old, holders }: { nextUp: CompetitionListItem[]; old: CompetitionListItem[]; holders: TitleHolder[] }) {
  return (
    <>
      <Text style={styles.section}>{t('Upcoming competitions')}</Text>
      {nextUp.length === 0 ? (
        <Text style={styles.emptyText}>{t('No upcoming competitions yet.')}</Text>
      ) : (
        <View style={styles.table}>
          {nextUp.map((c) => (
            <View key={c.id} style={styles.listRow}>
              <View style={{ flex: 1 }}>
                <Text verbatim style={styles.name} numberOfLines={2}>{c.name}</Text>
                <Text style={styles.meta}>{t('Starts in {time}', { time: timeLeft(c.starts_at) })} · {durationText(c.starts_at, c.ends_at)}</Text>
              </View>
            </View>
          ))}
        </View>
      )}
      <Text style={styles.section}>{t('Title holders')}</Text>
      {holders.length === 0 ? (
        <Text style={styles.emptyText}>{t('No title holders yet.')}</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.holdersScroll} contentContainerStyle={styles.holders}>
          {holders.map((h) => (
            <Pressable
              key={h.competition_id}
              style={styles.holder}
              onPress={() => openWinningPost(h, holders)}
              accessibilityRole="button"
              accessibilityLabel={`${personName(holderPerson(h))}, ${h.competition_name}`}>
              <View style={styles.holderRing}>
                <View style={styles.holderInner}>
                  <Avatar person={holderPerson(h)} size={64} />
                </View>
              </View>
              <Text verbatim style={styles.holderName} numberOfLines={1}>{personName(holderPerson(h)).split(' ')[0]}</Text>
              <Text verbatim style={styles.holderComp} numberOfLines={2}>{h.competition_name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <Text style={styles.section}>{t('Old competitions')}</Text>
      {old.length === 0 ? (
        <Text style={styles.emptyText}>{t('No old competitions yet.')}</Text>
      ) : (
        <View style={styles.table}>
          {old.map((c) => (
            <Pressable
              key={c.id}
              style={styles.listRow}
              onPress={() => router.push({ pathname: '/competition-communities', params: { id: c.id, name: c.name } })}
              accessibilityRole="button"
              accessibilityLabel={c.name}>
              <View style={{ flex: 1 }}>
                <Text verbatim style={styles.name} numberOfLines={2}>{c.name}</Text>
                <Text verbatim style={styles.meta}>{durationText(c.starts_at, c.ends_at)}{c.winner ? ` · ${t('Winner: {name}', { name: c.winner })}` : ''}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color={colors.navy} />
            </Pressable>
          ))}
        </View>
      )}
    </>
  );
}

const holderPerson = (h: TitleHolder) => ({ id: h.user_id, username: h.username, display_name: h.display_name, avatar_path: h.avatar_path });

function MemberLine({ m, all, compId }: { m: TopMember; all: TopMember[]; compId?: string }) {
  return (
    <Pressable
      style={styles.row}
      onPress={() => (compId ? openCompetitionRanking(m, compId, all) : openWinningPost(m, all))}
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
  // The banner on show is a look with its length, place in the strip and count; the campaign is added by the server from the banner.
  useImpression('competition_banner', banners[i]?.id, { surface: 'banner', pos: i });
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
  const pictureOnly = !!uri && !b.title.trim() && !b.body.trim();
  const body = (
    <>
      {uri ? (
        <View>
          <Image source={{ uri }} style={{ width, height: Math.round(width / 3) }} contentFit="cover" accessibilityIgnoresInvertColors />
          {pictureOnly ? <View style={styles.pictureBubble}><Text style={styles.pictureBubbleText}>{label}</Text></View> : null}
        </View>
      ) : null}
      {pictureOnly ? null : <View style={styles.bannerRow}>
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
      </View>}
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
        track('click', { type: 'competition_banner', id: b.id, surface: 'banner', props: { competition: compId } });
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
  stats: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 28, rowGap: 10, marginTop: 6 },
  stat: { alignItems: 'center' },
  statNum: { fontFamily: fonts.extraBold, fontSize: 24, color: colors.white },
  statLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.lightBlue },
  banner: { backgroundColor: colors.lightBlue, borderRadius: 14, overflow: 'hidden' },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.lightBlue },
  dotOn: { backgroundColor: colors.navy },
  bannerMark: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  pictureBubble: { position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(40,48,58,0.85)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  pictureBubbleText: { fontFamily: fonts.semiBold, fontSize: 8.5, color: colors.white },
  sponsored: { fontFamily: fonts.semiBold, fontSize: 10.5, color: colors.muted },
  rule: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted, textAlign: 'center' },
  section: { fontFamily: fonts.extraBold, fontSize: 17, color: ui.deep },
  table: { backgroundColor: ui.card, borderRadius: 16, borderWidth: 1, borderColor: ui.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.border },
  rank: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lightBlue },
  rankFirst: { backgroundColor: colors.yellow },
  rankText: { fontFamily: fonts.extraBold, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.extraBold, fontSize: 15.5, color: ui.deep },
  meta: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted },
  score: { fontFamily: fonts.extraBold, fontSize: 18, color: ui.deep },
  more: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.yellow, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14 },
  moreText: { flex: 1, fontFamily: fonts.extraBold, fontSize: 15.5, color: colors.navy },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.border },
  holdersScroll: { flexGrow: 0, marginHorizontal: -16 },
  holders: { paddingHorizontal: 16, gap: 14 },
  holder: { width: 92, alignItems: 'center', gap: 4 },
  holderRing: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.yellow },
  holderInner: { borderRadius: 32, overflow: 'hidden' },
  holderName: { fontFamily: fonts.bold, fontSize: 13, color: ui.deep, maxWidth: 92, textAlign: 'center' },
  holderComp: { fontFamily: fonts.semiBold, fontSize: 11.5, color: colors.muted, textAlign: 'center', lineHeight: 15 },
  winner: { fontFamily: fonts.serif, fontSize: 24, color: ui.deep, textAlign: 'center' },
  emptyInline: { alignItems: 'center', paddingVertical: 24, gap: 12 },
  emptyTitle: { fontFamily: fonts.serif, fontSize: 30, color: ui.deep, textAlign: 'center' },
  emptyText: { fontFamily: fonts.medium, fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 22 },
});
