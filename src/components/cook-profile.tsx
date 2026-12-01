import { useMenuOff } from '@/lib/app-status';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { startCompose } from '@/lib/photo-flow';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { SOCIALS } from '@/lib/social';
import { Alert } from '@/lib/alert';
import { FlipIcon } from '@/components/flip-icon';
import { ActionSheet, type SheetAction } from '@/components/action-sheet';
import { Avatar } from '@/components/avatar';
import { DishCard } from '@/components/dish-card';
import { RankBadge } from '@/components/rank-badge';
import { colors, fonts } from '@/constants/theme';
import {
  type CookProfile,
  type CookStats,
  fetchCookDishes,
  fetchCookProfile,
  fetchCookStats,
  fetchReviews,
  fetchSignatures,
  isFollowing,
  type Review,
  setFollowing,
  type Signature,
} from '@/lib/cooks';
import { confirmBlock, isBlocked, unblockMember } from '@/lib/blocks';
import { ReportSheet, type ReportTarget } from '@/components/report-sheet';
import { useMyLocation } from '@/lib/location';
import { type Dish, mediaUrl, personName } from '@/lib/posts';
import { type Badge, fetchBadges } from '@/lib/rankings';
import { useSession } from '@/lib/session';
import { fetchStoryRing } from '@/lib/stories';
import { useScrollImpressions } from '@/lib/impressions';
import { useLive } from '@/lib/live';
import { VerifiedTick } from '@/lib/verified';
import { CriticBadge } from '@/lib/critics';
import { shareLink } from '@/lib/share';
import { markFollowed } from '@/components/follow-button';

type Tab = 'posts' | 'today' | 'reviews';

const TABS: { key: Tab; label: string }[] = [
  { key: 'posts', label: 'Posts' },
  { key: 'today', label: "Today's menu" },
  { key: 'reviews', label: 'Reviews' },
];

/**
 * Profile from the design (flow 12): handle bar, photo, name, rating, bio, Follow and Message,
 * Communities / Followers / Following, then the tabs Posts (photo grid), Today's menu and Reviews.
 * Used for other cooks (with a back arrow) and for my own Profile tab (with my actions and a footer).
 * The rank line ("#1 in Mohandeseen") comes with the Masters, which is not in the launch build.
 */
export function CookProfileView({ id, onBack, actions, footer, barRight }: { id: string; onBack?: () => void; actions?: ReactNode; footer?: ReactNode; barRight?: ReactNode}) {
  const { session } = useSession();
  const { width: screenW } = useWindowDimensions();
  const tile = Math.floor((screenW - 44 - 8) / 2);
  const here = useMyLocation();
  const [cook, setCook] = useState<CookProfile | null | undefined>(undefined);
  const [stats, setStats] = useState<CookStats | null>(null);
  const menuOff = useMenuOff();
  const [tab, setTab] = useState<Tab>('posts');
  // Which photos of the grid were looked at, and for how long (only while the Posts tab shows).
  const seen = useScrollImpressions('profile', `${id}:${tab}`);
  const [dishes, setDishes] = useState<Dish[] | null>(null);
  const [posts, setPosts] = useState<Signature[] | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [following, setFollowingState] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [ring, setRing] = useState<'none' | 'unseen' | 'seen'>('none');
  const [menu, setMenu] = useState<{ title: string; actions: SheetAction[] } | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);

  const me = session?.user.id ?? null;
  const mine = me === id;

  const load = useCallback(() => {
    fetchCookProfile(id).then(setCook, () => setCook(null));
    fetchCookStats(id).then(setStats, () => setStats(null));
    fetchCookDishes(id).then(setDishes, () => setDishes([]));
    fetchSignatures(id).then(setPosts, () => setPosts([]));
    fetchReviews(id).then(setReviews, () => setReviews([]));
    fetchBadges([id], true).then((m) => setBadges(m.get(id) ?? []), () => {});
    fetchStoryRing(id).then(setRing, () => setRing('none'));
    if (me && !mine) {
      isFollowing(me, id).then(setFollowingState, () => {});
      isBlocked(id).then(setBlocked, () => {});
    }
  }, [id, me, mine]);

  // Counts, posts and reviews reload when anything changes in the app (a follow, an order, a review...) and when this screen comes back into view.
  useLive(load);

  async function onFollow() {
    if (!me) return router.push('/sign-up');
    const next = !following;
    setBusy(true);
    setFollowingState(next);
    setStats((s) => (s ? { ...s, followers: Math.max(0, s.followers + (next ? 1 : -1)) } : s));
    try {
      await setFollowing(me, id, next);
      markFollowed(me, id, next);
    } catch {
      setFollowingState(!next);
      fetchCookStats(id).then(setStats, () => {});
    } finally {
      setBusy(false);
    }
  }

  if (cook === undefined) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <ActivityIndicator color={colors.teal} />
      </SafeAreaView>
    );
  }
  if (!cook) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.bar}>
          {onBack ? <BarIcon name="arrow-back" label="Back" onPress={onBack} /> : <View style={styles.barSlot} />}
        </View>
        <Text style={[styles.muted, { marginTop: 30, textAlign: 'center' }]}>We couldn’t find this profile.</Text>
      </SafeAreaView>
    );
  }

  const handle = cook.username ? `@${cook.username}` : personName(cook);

  // Block / unblock and report this member, from the "…" on their profile.
  function openMyPhoto() {
    const actions: SheetAction[] = [{ label: 'Change profile photo', onPress: () => router.push('/edit-profile') }, { label: 'Add to your story', onPress: () => startCompose('story', '/compose/story') }];
    if (ring !== 'none') actions.push({ label: 'View your story', onPress: () => router.push({ pathname: '/story/[id]', params: { id } }) });
    if (!cook?.avatar_path && ring === 'none') return router.push('/edit-profile');
    setMenu({ title: 'Profile photo', actions });
  }

  function openMore() {
    if (!cook) return;
    const name = personName(cook);
    setMenu({
      title: name,
      actions: [
        blocked
          ? { label: `Unblock ${name}`, onPress: () => unblockMember(id).then(() => setBlocked(false), () => Alert.alert('We couldn’t unblock this person', 'Check your connection and try again.')) }
          : { label: `Block ${name}`, destructive: true, onPress: () => confirmBlock(name, id, () => setBlocked(true)) },
        {
          label: 'Report this member',
          destructive: true,
          onPress: () => (me ? setTimeout(() => setReport({ me, name, profileId: id }), 350) : undefined),
        },
      ],
    });
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.bar}>
        {onBack ? <BarIcon name="arrow-back" label="Back" onPress={onBack} /> : <View style={styles.barSlot} />}
        <Text style={styles.handle}>{handle}</Text>
        {barRight ?? (
          <View style={styles.barRightRow}>
            <BarIcon name="ios-share" label="Share profile" onPress={() => shareLink('cook', cook.id, `${personName(cook)} on tabkheen A (${handle})`)} />
            {me && !mine ? <BarIcon name="more-horiz" label="More" onPress={openMore} /> : null}
          </View>
        )}
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} {...seen.scrollProps}>
        <View style={styles.top}>
          <View style={styles.avatarBox}>
            {ring === 'none' ? (
              // Your own photo: tapping it offers the choices (like Instagram). With no photo yet it goes straight to choosing one.
              mine ? (
                <Pressable onPress={openMyPhoto} accessibilityRole="button" accessibilityLabel={cook.avatar_path ? 'Profile photo options' : 'Add a profile photo'}>
                  <Avatar person={cook} size={86} />
                </Pressable>
              ) : (
                <Avatar person={cook} size={86} />
              )
            ) : (
              // Like Instagram: a live story puts a ring around the photo, and tapping the photo opens the story.
              <Pressable onPress={() => (mine ? openMyPhoto() : router.push({ pathname: '/story/[id]', params: { id } }))} accessibilityRole="button" accessibilityLabel={mine ? 'Your photo and story' : `${personName(cook)}'s story`} style={[styles.storyRing, ring === 'unseen' ? styles.ringUnseen : styles.ringSeen]}>
                <Avatar person={cook} size={74} />
              </Pressable>
            )}
            {mine ? (
              <Pressable onPress={() => startCompose('story', '/compose/story')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Add a story" style={styles.addStory}>
                <MaterialIcons name="add" size={18} color={colors.navy} />
              </Pressable>
            ) : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.row}>
              <Text style={styles.name} numberOfLines={1}>{personName(cook)}</Text>
              <VerifiedTick id={cook.id} size={16} />
              <CriticBadge id={cook.id} />
            </View>
            {badges.length ? <View style={styles.badges}>{badges.map((b) => <RankBadge key={`${b.kind}:${b.communityId}`} badge={b} />)}</View> : null}
            {cook.area && !mine ? <Text style={styles.area} numberOfLines={1}>{cook.area}</Text> : null}
            {stats?.rating != null ? (
              <Text style={styles.rating}>
                <Text style={{ color: colors.yellow }}>★</Text> {stats.rating.toFixed(1)} <Text style={styles.muted}>({stats.reviews})</Text>
              </Text>
            ) : null}
          </View>
        </View>
        {cook.bio ? <Text verbatim style={styles.bio}>{cook.bio}</Text> : null}
        {SOCIALS.some((x) => cook[x.column]) ? (
          <View style={styles.socials}>
            {SOCIALS.filter((x) => cook[x.column]).map((x) => (
              <Pressable key={x.kind} style={styles.social} onPress={() => Linking.openURL(cook[x.column]!).catch(() => null)} accessibilityRole="link" accessibilityLabel={x.label}>
                <FontAwesome5 name={x.kind} size={18} color={colors.navy} />
              </Pressable>
            ))}
          </View>
        ) : null}

        {mine ? (
          <>
            {actions ? <View style={styles.btns}>{actions}</View> : null}
            <Pressable style={styles.myRanks} onPress={() => router.push('/my-rankings')} accessibilityRole="button" accessibilityLabel="My rankings">
              <MaterialIcons name="military-tech" size={18} color={colors.navy} />
              <Text style={styles.myRanksText}>My rankings</Text>
              <FlipIcon name="chevron-right" size={18} color={colors.muted} />
            </Pressable>
          </>
        ) : (
          <View style={styles.btns}>
            <Pressable
              style={[styles.btn, { flex: 1, backgroundColor: following ? colors.white : colors.teal, borderWidth: 1, borderColor: following ? colors.line : colors.teal }]}
              onPress={onFollow}
              disabled={busy}
              accessibilityRole="button">
              <Text style={styles.btnText}>{following ? 'Following' : 'Follow'}</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, { flex: 1, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }]}
              onPress={() => (me ? router.push({ pathname: '/chat/[id]', params: { id } }) : router.push('/sign-up'))}
              accessibilityRole="button">
              <Text style={styles.btnText}>Message</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.stats}>
          <Stat value={stats ? String(stats.communities) : '–'} label="Communities" onPress={() => router.push({ pathname: '/communities-of/[id]', params: { id } })} />
          <Stat value={stats ? String(stats.followers) : '–'} label="Followers" middle onPress={() => router.push({ pathname: '/people/[id]', params: { id, kind: 'followers' } })} />
          <Stat value={stats ? String(stats.following) : '–'} label="Following" onPress={() => router.push({ pathname: '/people/[id]', params: { id, kind: 'following' } })} />
        </View>

        <View style={styles.tabs}>
          {TABS.filter((t) => !(menuOff && t.key === 'today')).map((t) => (
            <Pressable key={t.key} style={[styles.tab, tab === t.key && styles.tabOn]} onPress={() => setTab(t.key)} accessibilityRole="button" accessibilityState={{ selected: tab === t.key }}>
              <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        {tab === 'posts' ? (
          posts === null ? (
            <ActivityIndicator color={colors.teal} style={{ marginTop: 20 }} />
          ) : posts.length ? (
            <View style={styles.grid} onLayout={seen.groupLayout('grid')}>
              {posts.map((p, pi) => {
                const uri = mediaUrl(p.media_path);
                return (
                  <Pressable key={p.id} onLayout={seen.itemLayout('grid', 'post', p.id, pi)} style={[styles.cell, { width: tile, height: tile }]} onPress={() => router.push({ pathname: '/post/[id]', params: { id: p.id, by: id } })} accessibilityRole="button" accessibilityLabel={p.caption ?? 'Signature dish'}>
                    {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text verbatim style={styles.cellText} numberOfLines={5}>{p.caption}</Text>}
                    {p.more ? <MaterialIcons name="collections" size={18} color={colors.white} style={styles.stack} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={styles.empty}>{mine ? 'Share your first signature dish from the Post tab.' : 'No posts yet.'}</Text>
          )
        ) : null}

        {tab === 'today' && !menuOff ? (
          <View style={styles.list}>
            {dishes === null ? (
              <ActivityIndicator color={colors.teal} />
            ) : dishes.length ? (
              dishes.map((d) => <DishCard key={d.id} dish={d} here={here} badges={badges} onPress={() => router.push({ pathname: '/dish/[id]', params: { id: d.id } })} />)
            ) : (
              <Text style={styles.empty}>Nothing on today’s menu.</Text>
            )}
          </View>
        ) : null}

        {tab === 'reviews' ? (
          <View style={styles.list}>
            {reviews === null ? (
              <ActivityIndicator color={colors.teal} />
            ) : reviews.length ? (
              reviews.map((r) => (
                <View key={r.id} style={styles.review}>
                  <View style={styles.row}>
                    <Avatar person={r.reviewer} size={32} />
                    <Text style={styles.reviewer}>{personName(r.reviewer)}</Text>
                    <View style={[styles.row, { marginLeft: 'auto' }]}>
                      <MaterialIcons name="star" size={16} color={colors.yellow} />
                      <Text style={styles.reviewer}>{r.rating}</Text>
                    </View>
                  </View>
                  {r.body ? <Text verbatim style={styles.reviewBody}>{r.body}</Text> : null}
                </View>
              ))
            ) : (
              <Text style={styles.empty}>No reviews yet.</Text>
            )}
          </View>
        ) : null}

        {footer}
      </ScrollView>
      <ActionSheet title={menu?.title ?? null} actions={menu?.actions ?? []} onClose={() => setMenu(null)} />
      <ReportSheet target={report} onClose={() => setReport(null)} onBlocked={() => setBlocked(true)} />
    </SafeAreaView>
  );
}

function BarIcon({ name, label, onPress }: { name: 'arrow-back' | 'ios-share' | 'more-horiz'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} style={styles.barSlot} accessibilityRole="button" accessibilityLabel={label}>
      {name === 'arrow-back' ? <FlipIcon name={name} size={28} color={colors.ink} /> : <MaterialIcons name={name} size={28} color={colors.ink} />}
    </Pressable>
  );
}

function Stat({ value, label, middle, onPress }: { value: string; label: string; middle?: boolean; onPress: () => void }) {
  return (
    <Pressable style={[styles.stat, middle && styles.statMiddle]} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  center: { alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6 },
  barRightRow: { flexDirection: 'row', alignItems: 'center' },
  barSlot: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  handle: { fontFamily: fonts.bold, fontSize: 18, color: colors.ink },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 22, paddingTop: 14 },
  // Same size as the plain photo (86), so the page does not move when a story starts or ends.
  avatarBox: { width: 86, height: 86 },
  addStory: { position: 'absolute', right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.white },
  storyRing: { width: 86, height: 86, borderRadius: 43, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  ringUnseen: { borderColor: colors.yellow },
  ringSeen: { borderColor: 'rgba(40,48,58,0.2)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink, flexShrink: 1 },
  badges: { gap: 5, marginTop: 4 },
  stack: { position: 'absolute', top: 6, right: 6, textShadowColor: 'rgba(0,0,0,.45)', textShadowRadius: 4 },
  myRanks: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 22, marginTop: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  myRanksText: { flex: 1, fontFamily: fonts.bold, fontSize: 14, color: colors.navy },
  area: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.muted, marginTop: 2 },
  rating: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink, marginTop: 3 },
  muted: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.muted },
  socials: { flexDirection: 'row', gap: 10, paddingHorizontal: 22, paddingTop: 10 },
  social: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  bio: { fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.ink, paddingHorizontal: 22, paddingTop: 12 },
  btns: { flexDirection: 'row', gap: 8, paddingHorizontal: 22, paddingTop: 14 },
  btn: { borderRadius: 12, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  btnText: { fontFamily: fonts.extraBold, fontSize: 14, color: colors.ink },
  stats: { flexDirection: 'row', marginHorizontal: 22, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center' },
  statMiddle: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.line },
  statValue: { fontFamily: fonts.extraBold, fontSize: 17, color: colors.ink },
  statLabel: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.muted },
  tabs: { flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  tab: { flex: 1, alignItems: 'center', paddingTop: 11, paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: colors.ink },
  tabText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.muted },
  tabTextOn: { fontFamily: fonts.extraBold, color: colors.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 22, paddingTop: 12, paddingBottom: 20 },
  cell: { borderRadius: 12, overflow: 'hidden', backgroundColor: colors.cream, padding: 10, justifyContent: 'center' },
  cellText: { fontFamily: fonts.medium, fontSize: 13, color: colors.ink },
  list: { gap: 12, paddingHorizontal: 22, paddingTop: 14 },
  empty: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.muted, textAlign: 'center', paddingTop: 22, paddingHorizontal: 22 },
  review: { backgroundColor: colors.white, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 12, gap: 6 },
  reviewer: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink },
  reviewBody: { fontFamily: fonts.medium, fontSize: 14, color: colors.ink },
});
