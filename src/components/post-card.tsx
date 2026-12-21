import { tick } from '@/lib/haptics';
import { MentionText } from '@/components/mention-text';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, View } from 'react-native';

import { impressionSlide } from '@/lib/impressions';
import { Text } from '@/components/text';
import { Avatar } from '@/components/avatar';
import { FollowButton } from '@/components/follow-button';
import { RankBadge } from '@/components/rank-badge';
import { ZoomView } from '@/components/zoom-view';
import { CraveMeter } from '@/components/crave-meter';
import { RecipeSheet } from '@/components/recipe-sheet';
import { colors, fonts, ui } from '@/constants/theme';
import type { FeedPost } from '@/lib/feed';
import { fmtAgo, fmtLive } from '@/lib/format';
import { mediaUrl, personName } from '@/lib/posts';
import type { Badge } from '@/lib/rankings';
import { CriticBadge } from '@/lib/critics';
import { VerifiedTick } from '@/lib/verified';
import { track } from '@/lib/track';
import { Pressable } from '@/components/pressable';

/** One signature-dish post in the Home feed (design s6): cook line, photo, caption, likes, comments, share. */
export function PostCard({
  post,
  badges,
  meters,
  onLike,
  onLikes,
  onSave,
  onComments,
  onShare,
  onMore,
  fullShape = false,
  maxCardHeight,
  story = null,
  onStory,
  onOpen,
}: {
  post: FeedPost;
  /** The post page shows the photo in its own shape; the feed keeps it square. */
  fullShape?: boolean;
  /** In the full-screen pager: the room the whole card may use; the photo takes what is left after the rest of the card. */
  maxCardHeight?: number;
  /** The cook has a live story: a ring on the avatar (bright when not seen yet), and a tap opens it. */
  story?: 'unseen' | 'seen' | null;
  onStory?: () => void;
  /** One tap on the photo (the feed opens the full-screen pager; inside the pager there is nothing to open). */
  onOpen?: () => void;
  badges?: Badge[];
  /** Live distance to the cook in metres, when both positions are known. */
  meters: number | null;
  onLike: () => void;
  /** Opens the list of who liked the post (tap the count, like Instagram). */
  onLikes: () => void;
  onSave: () => void;
  onComments: () => void;
  onShare: () => void;
  onMore: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [hideInfo, setHideInfo] = useState(false);
  // Double-tap the photo to like, like Instagram: a heart pops up on the photo. It only likes; the heart button below is what unlikes.
  const lastTap = useRef(0);
  const [pop] = useState(() => new Animated.Value(0));
  // The like heart springs up a little when it turns on.
  const [heart] = useState(() => new Animated.Value(1));
  const wasLiked = useRef(post.liked);
  useEffect(() => {
    if (post.liked && !wasLiked.current) {
      heart.setValue(0.7);
      Animated.spring(heart, { toValue: 1, useNativeDriver: true, friction: 3, tension: 200 }).start();
    }
    wasLiked.current = post.liked;
  }, [post.liked, heart]);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (openTimer.current) clearTimeout(openTimer.current); }, []);
  // One tap opens the full-screen pager (the feed shows the photo square); two quick taps like it, as on Instagram.
  function onPhotoTap(now: number, at = 0) {
    if (now - lastTap.current > 320) {
      lastTap.current = now;
      // On the full-screen view one tap hides the name row that sits on the photo, and the next tap brings it back (like Reels).
      if (onOpen) openTimer.current = setTimeout(onOpen, 330);
      else if (overlay) openTimer.current = setTimeout(() => setHideInfo((h) => !h), 330);
      return;
    }
    lastTap.current = 0;
    if (openTimer.current) clearTimeout(openTimer.current);
    if (!post.liked) {
      tick();
      onLike();
    }
    pop.setValue(0);
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5, tension: 160 }),
      Animated.delay(350),
      Animated.timing(pop, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start();
  }
  const photo = mediaUrl(post.media_path);
  // A carousel post: the first photo plus the others, swiped sideways like Instagram.
  const photos = [photo, ...(post.extra_media ?? []).map((m) => mediaUrl(m))].filter((u): u is string => !!u);
  // The feed shows a square (the part the cook chose, centred for older posts). The post page and the full-screen pager show the whole photo in its own
  // shape, never cropped: as wide as the card allows, and as tall as the screen has room for after the name row and the buttons below it
  // (measured, not guessed). If the room is short the photo gets narrower and sits centred on the white card, so there are no coloured bars.
  const [wrapW, setWrapW] = useState(0);
  const [chrome, setChrome] = useState(230);
  const ownAspect = post.media_aspect ?? 1;
  // The name row stays above the photo (as everywhere else). Only when the whole photo would not fit with it there does it move onto the top of
  // the photo (like Reels) so the photo can use that room. headH is measured while the row is above the photo.
  const [headH, setHeadH] = useState(96);
  const canOverlay = fullShape && maxCardHeight != null && !!photo;
  const [ovl, setOvl] = useState(false);
  const fitsAbove = !wrapW || maxCardHeight == null || wrapW / ownAspect <= maxCardHeight - (ovl ? chrome + headH : chrome);
  const overlay = canOverlay && !fitsAbove;
  if (ovl !== overlay) setOvl(overlay);
  const roomH = maxCardHeight != null ? Math.max(160, maxCardHeight - chrome) : Infinity;
  const fullH = fullShape && wrapW ? Math.min(wrapW / ownAspect, roomH) : null;
  const shape = fullShape
    ? fullH
      ? { height: fullH, width: Math.min(wrapW, fullH * ownAspect), alignSelf: 'center' as const }
      : { aspectRatio: ownAspect }
    : { aspectRatio: 1 };
  const fit = fullShape ? ('contain' as const) : ('cover' as const);
  const at = (i: number) => {
    const f = fullShape ? null : post.media_focus?.[i] ?? post.media_focus?.[0];
    return f ? { left: `${Math.round(f.x * 100)}%` as const, top: `${Math.round(f.y * 100)}%` as const } : undefined;
  };
  const [slide, setSlide] = useState(0);
  const [slideW, setSlideW] = useState(0);
  const meta = meters != null ? fmtLive(meters) : fmtAgo(Date.parse(post.created_at));

    const headEl = (
      <View style={[styles.head, overlay && styles.headOver]} onLayout={(e) => { if (!overlay) { const h = Math.round(e.nativeEvent.layout.height) + 10; setHeadH((x) => (Math.abs(x - h) > 2 ? h : x)); } }}>
        <Pressable
          onPress={() => (story && onStory ? onStory() : router.push({ pathname: '/cook/[id]', params: { id: post.author_id } }))}
          accessibilityRole="button"
          accessibilityLabel={story ? `${personName(post.author)}'s story` : `${personName(post.author)}'s profile`}>
          {story ? (
            <View style={[styles.storyRing, story === 'unseen' ? styles.storyUnseen : styles.storySeen]}>
              <Avatar person={post.author} size={42} />
            </View>
          ) : (
            <Avatar person={post.author} size={42} />
          )}
        </Pressable>
        <View style={styles.nameCol}>
          <Pressable style={styles.nameRow} onPress={() => router.push({ pathname: '/cook/[id]', params: { id: post.author_id } })} accessibilityRole="link" accessibilityLabel={`${personName(post.author)}'s profile`}>
            <Text style={[styles.name, overlay && styles.light]} numberOfLines={1}>{personName(post.author)}</Text>
            <VerifiedTick id={post.author_id} size={16} />
            <CriticBadge id={post.author_id} />
          </Pressable>
          {badges?.map((b) => <RankBadge key={b.kind} badge={b} />)}
          {post.area ? (
            <View style={styles.areaRow}>
              <MaterialIcons name="place" size={14} color={colors.teal} />
              <Text style={[styles.areaText, overlay && styles.light]} numberOfLines={1}>{post.area}</Text>
            </View>
          ) : null}
          <Text style={[styles.meta, overlay && styles.lightSoft]} numberOfLines={1}>
            {meta}
          </Text>
        </View>
        <FollowButton id={post.author_id} light={overlay} />
        <Pressable onPress={onMore} hitSlop={10} accessibilityLabel="More">
          <MaterialIcons name="more-horiz" size={22} color={overlay ? colors.white : colors.muted} />
        </Pressable>
      </View>
  );

  const photoW = Math.min(wrapW, (fullH ?? wrapW) * ownAspect);
  const sideGap = Math.max(0, (wrapW - photoW) / 2);
  const overEl = overlay && !hideInfo ? <View style={[styles.over, { left: sideGap, right: sideGap }]}>{headEl}</View> : null;

  return (
    <View style={styles.post} onLayout={(e) => { if (fullShape && fullH && maxCardHeight != null) { const c = Math.max(120, Math.round(e.nativeEvent.layout.height - fullH) + 12); setChrome((x) => (Math.abs(x - c) > 2 ? c : x)); } }}>
      {overlay ? null : headEl}
      {photos.length > 1 ? (
        <ZoomView>
        <View style={styles.photoWrap} onLayout={(e) => { setSlideW(e.nativeEvent.layout.width); setWrapW(e.nativeEvent.layout.width); }}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            style={styles.carousel}
            onMomentumScrollEnd={(e) => {
              if (!slideW) return;
              const k = Math.round(e.nativeEvent.contentOffset.x / slideW);
              setSlide(k);
              impressionSlide('post', post.id, k);
            }}
            scrollEventThrottle={16}>
            {photos.map((uri, i) => (
              <Pressable key={uri} onPress={(e) => onPhotoTap(e.nativeEvent.timestamp, i)} accessible={false}>
                <Image source={{ uri }} style={[styles.photo, fullShape && styles.photoWhole, shape, slideW ? { width: slideW } : null]} contentFit={fit} contentPosition={at(i)} />
              </Pressable>
            ))}
          </ScrollView>
          {overEl}
          <View pointerEvents="none" style={[styles.counter, overlay && styles.counterLow]}>
            <Text style={styles.counterText}>{slide + 1}/{photos.length}</Text>
          </View>
          <View pointerEvents="none" style={styles.dots}>
            {photos.map((_, i) => (
              <View key={i} style={[styles.dot, i === slide && styles.dotOn]} />
            ))}
          </View>
          <Animated.View pointerEvents="none" style={[styles.burst, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.1] }) }] }]}>
            <Ionicons name="heart" size={96} color={colors.white} style={styles.burstHeart} />
          </Animated.View>
        </View>
        </ZoomView>
      ) : photo ? (
        <ZoomView>
        <Pressable onPress={(e) => onPhotoTap(e.nativeEvent.timestamp)} accessible={false} style={styles.photoWrap} onLayout={(e) => setWrapW(e.nativeEvent.layout.width)}>
          <Image source={{ uri: photo }} style={[styles.photo, fullShape && styles.photoWhole, shape]} contentFit={fit} contentPosition={at(0)} />
          {overEl}
          <Animated.View pointerEvents="none" style={[styles.burst, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.1] }) }] }]}>
            <Ionicons name="heart" size={96} color={colors.white} style={styles.burstHeart} />
          </Animated.View>
        </Pressable>
        </ZoomView>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.act}>
          <Pressable onPress={() => { if (!post.liked) tick(); onLike(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={post.liked ? 'Unlike' : 'Like'}>
            <Animated.View style={{ transform: [{ scale: heart }] }}>
              <Ionicons name={post.liked ? 'heart' : 'heart-outline'} size={27} color={post.liked ? ui.deepTeal : ui.deep} />
            </Animated.View>
          </Pressable>
          <Pressable onPress={onLikes} disabled={post.likes === 0} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${post.likes} likes. See who liked`}>
            <Text style={styles.n}>{post.likes}</Text>
          </Pressable>
        </View>
        <Pressable style={styles.act} onPress={onComments} hitSlop={8} accessibilityRole="button" accessibilityLabel="Comments">
          <Ionicons name="chatbubble-outline" size={25} color={ui.deep} />
          <Text style={styles.n}>{post.comments}</Text>
        </Pressable>
        <Pressable style={styles.act} onPress={onShare} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share">
          <Ionicons name="arrow-redo-outline" size={26} color={ui.deep} />
        </Pressable>
        {post.recipe ? (
          <Pressable style={styles.recipePill} onPress={() => { track('recipe_open', { type: 'post', id: post.id }); setRecipeOpen(true); }} hitSlop={6} accessibilityRole="button" accessibilityLabel="Show the recipe">
            <MaterialIcons name="menu-book" size={15} color={colors.white} />
            <Text style={styles.recipePillText}>Recipe</Text>
          </Pressable>
        ) : null}
        <Pressable style={[styles.act, { marginLeft: 'auto' }]} onPress={() => { if (!post.saved) tick(); onSave(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={post.saved ? 'Unsave post' : 'Save post'}>
          <Ionicons name={post.saved ? 'bookmark' : 'bookmark-outline'} size={25} color={post.saved ? ui.deepTeal : ui.deep} />
        </Pressable>
      </View>
      <CraveMeter post={post} />
      {post.caption ? (
        <Pressable onPress={() => cut && setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={open ? 'Show less' : 'Show the full description'}>
          {cut && !open ? (
            // Like Instagram: the first line ends with "…" and "more" follows on the same line.
            <View style={styles.firstLine}>
              <MentionText style={[styles.caption, styles.firstText]} numberOfLines={1}>
                {post.caption}
              </MentionText>
              <Text style={[styles.caption, styles.moreInline]}>more</Text>
            </View>
          ) : (
            <MentionText style={styles.caption}>{post.caption}</MentionText>
          )}
          {/* Invisible full-length copy: the only reliable way to know whether the 1-line version is cut off. */}
          <Text
            verbatim
            style={[styles.caption, styles.measure]}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onTextLayout={(e) => setCut(e.nativeEvent.lines.length > 1)}>
            {post.caption}
          </Text>
          {cut && open ? <Text style={styles.more}>less</Text> : null}
        </Pressable>
      ) : null}
      {post.recipe ? <RecipeSheet recipe={post.recipe} visible={recipeOpen} onClose={() => setRecipeOpen(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // A white rounded card on the warm page, with the photo inside it (design s6).
  post: { backgroundColor: ui.card, borderRadius: 22, borderWidth: 1, borderColor: ui.border, marginHorizontal: 14, marginTop: 14, padding: 14 },
  storyRing: { padding: 2, borderRadius: 27, borderWidth: 2.5 },
  storyUnseen: { borderColor: colors.yellow },
  storySeen: { borderColor: 'rgba(1,49,62,.2)' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  nameCol: { flex: 1, minWidth: 0, gap: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: ui.deep },
  meta: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.muted },
  areaRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  areaText: { fontFamily: fonts.bold, fontSize: 13, color: ui.deep },
  cooking: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, alignSelf: 'flex-start' },
  cookingText: { fontFamily: fonts.extraBold, fontSize: 13, color: ui.deep },
  photoWrap: { marginTop: 10, marginHorizontal: -14 },
  photo: { width: '100%', borderRadius: 0, backgroundColor: colors.cream },
  photoWhole: { backgroundColor: 'transparent' },
  headOver: { alignItems: 'center' },
  over: { position: 'absolute', top: 0, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 10 },
  light: { color: colors.white, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  lightSoft: { color: 'rgba(255,255,255,0.92)', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  carousel: { borderRadius: 0, overflow: 'hidden' },
  counter: { position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(40,48,58,.7)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  counterLow: { top: 'auto', bottom: 10 },
  counterText: { fontFamily: fonts.bold, fontSize: 12, color: colors.white },
  dots: { position: 'absolute', bottom: 10, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.55)' },
  dotOn: { backgroundColor: colors.white },
  burst: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  burstHeart: { textShadowColor: 'rgba(0,0,0,.35)', textShadowRadius: 14 },
  caption: { fontFamily: fonts.regular, fontSize: 14.5, lineHeight: 20, color: ui.deep, paddingTop: 8 },
  measure: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  firstLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  firstText: { flexShrink: 1 },
  moreInline: { fontFamily: fonts.bold, color: colors.muted, flexShrink: 0 },
  more: { fontFamily: fonts.bold, fontSize: 14, color: colors.muted, paddingTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 28, paddingTop: 12 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  recipePill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: ui.deep, borderRadius: 999, paddingHorizontal: 11, height: 28 },
  recipePillText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.white },
  n: { fontFamily: fonts.semiBold, fontSize: 16, color: ui.deep },
});
