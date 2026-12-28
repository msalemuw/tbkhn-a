import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { craveNow, craveSwipe, fetchCraveResults, setCrave, subscribeCrave } from '@/lib/crave';
import type { FeedPost } from '@/lib/feed';
import { bump, done, tick } from '@/lib/haptics';
import { isRTL } from '@/lib/i18n';
import { useSession } from '@/lib/session';

// Crave (founder brief, 2026-12-21): an optional 1 to 5 swipe under a dish post, "how much do you crave this?". Five cells, a bowl
// with 0 to 4 steam lines in each. It never touches likes or the competition. Premium at rest (white, thin light blue), playful in
// motion (yellow fills, the active cell grows, a golden curve follows the finger). Everything here is plain views and images, so it
// ships as an ordinary update (no new native module).
const ICONS = [
  require('../../assets/crave/icon-1.png'),
  require('../../assets/crave/icon-2.png'),
  require('../../assets/crave/icon-3.png'),
  require('../../assets/crave/icon-4.png'),
  require('../../assets/crave/icon-5.png'),
];
const HEADER_ICON = require('../../assets/crave/icon-6.png');
const GAP = 7;
// Small notes of the swipe in progress for one post (kept outside React, so nothing re-renders for them).
type Note = { cur: number | null; started: boolean; ended: boolean };
const notes = new Map<string, Note>();
function noteOf(id: string): Note {
  let n = notes.get(id);
  if (!n) {
    n = { cur: null, started: false, ended: false };
    notes.set(id, n);
  }
  return n;
}
const CELL_H = 52;

export function CraveMeter({ post }: { post: FeedPost }) {
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const postId = post.id;
  const saved = useSyncExternalStore(subscribeCrave, () => craveNow(me, postId, post.crave));
  // While the finger is down: the level under it. While a save is on its way: what was chosen (the tick waits for the save to succeed).
  const [drag, setDrag] = useState<number | null>(null);
  const [pending, setPending] = useState<{ level: number | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [w, setW] = useState(0);
  const [trail, setTrail] = useState({ from: 0, to: 0 });
  const [reduce, setReduce] = useState(false);
  // How everyone voted, shown only after this member votes. Kept with the post and vote it belongs to, as cards are reused.
  const [fetched, setFetched] = useState<{ key: string; counts: number[] } | null>(null);
  const voteKey = `${postId}:${saved}`;
  const [fills] = useState(() => ICONS.map(() => new Animated.Value(0)));

  const g = noteOf(postId);
  const [scales] = useState(() => ICONS.map(() => new Animated.Value(1)));
  const [rays] = useState(() => new Animated.Value(0));
  const [trailOpacity] = useState(() => new Animated.Value(0));
  const [bob] = useState(() => new Animated.Value(0));

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);

  // The active cell grows a little and springs back when the finger leaves it.
  useEffect(() => {
    scales.forEach((s, i) => {
      Animated.spring(s, { toValue: drag === i + 1 && !reduce ? 1.12 : 1, useNativeDriver: true, friction: 6, tension: 160 }).start();
    });
    Animated.timing(rays, { toValue: drag != null && !reduce ? 1 : 0, duration: 120, useNativeDriver: true }).start();
  }, [drag, reduce, scales, rays]);

  // The steam of the active cell drifts upward while the finger is on it.
  useEffect(() => {
    if (drag == null || reduce) {
      bob.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: -3, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drag, reduce, bob]);

  useEffect(() => {
    if (!me || saved == null || me === post.author_id) return;
    let live = true;
    void fetchCraveResults(postId).then((counts) => {
      if (live && counts) setFetched({ key: voteKey, counts });
    });
    return () => {
      live = false;
    };
  }, [me, saved, postId, post.author_id, voteKey]);

  const counts = saved != null && !pending && drag == null && fetched?.key === voteKey ? fetched.counts : null;
  const total = counts ? counts.reduce((a, b) => a + b, 0) : 0;
  const share = (i: number) => (counts && total ? Math.round((counts[i] * 100) / total) : 0);

  // The bars rise when the results arrive.
  useEffect(() => {
    fills.forEach((f, i) => {
      Animated.timing(f, { toValue: counts && total ? counts[i] / total : 0, duration: counts && !reduce ? 450 : 0, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    });
  }, [counts, total, reduce, fills]);

  const level = useCallback(
    (x: number) => {
      if (w <= 0) return 1;
      const from = isRTL ? w - x : x;
      return Math.min(5, Math.max(1, Math.ceil(from / (w / 5))));
    },
    [w],
  );
  const centre = useCallback((l: number) => (isRTL ? w - ((l - 0.5) * w) / 5 : ((l - 0.5) * w) / 5), [w]);

  const commit = useCallback(
    async (next: number | null) => {
      if (!me) return;
      const before = saved;
      setFailed(false);
      if (next === before) return;
      setPending({ level: next });
      const ok = await setCrave(me, postId, next, before);
      setPending(null);
      if (ok) done();
      else setFailed(true);
    },
    [me, postId, saved],
  );

  const pan = Gesture.Pan()
    .runOnJS(true)
    // Only a mostly sideways move rates; an up or down move stays a normal scroll of the feed.
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onStart((e) => {
      g.started = true;
      g.ended = false;
      const l = level(e.x);
      g.cur = l;
      setDrag(l);
      setTrail({ from: centre(l), to: centre(l) });
      trailOpacity.setValue(1);
      craveSwipe(postId, true);
      tick();
    })
    .onUpdate((e) => {
      const l = level(e.x);
      setTrail((t) => ({ from: t.from, to: Math.min(w, Math.max(0, e.x)) }));
      if (l !== g.cur) {
        g.cur = l;
        setDrag(l);
        if (l === 5) bump();
        else tick();
      }
    })
    .onEnd((_e, ok) => {
      g.ended = true;
      if (ok && g.cur != null) void commit(g.cur);
    })
    .onFinalize(() => {
      if (g.started && !g.ended) craveSwipe(postId, false);
      g.started = false;
      g.cur = null;
      setDrag(null);
      Animated.timing(trailOpacity, { toValue: 0, duration: 220, useNativeDriver: true }).start();
    });

  // A tap on a cell rates too (the easy way, and the one a screen reader uses). A tap on the level already saved takes the rating off.
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (!ok) return;
      const l = level(e.x);
      tick();
      void commit(l === saved ? null : l);
    });

  if (!me || me === post.author_id) return null;

  const shown = drag ?? (pending ? pending.level : saved);
  const label = failed ? 'Couldn’t save. Try again' : 'Vote to see results';
  // With a single vote there is nothing to compare with, and members are not told they are the only one.
  const result = counts && saved != null && total > 1 ? `${share(saved - 1)}% voted like you` : null;
  const spanLeft = Math.min(trail.from, trail.to);
  const span = Math.abs(trail.to - trail.from);

  return (
    <GestureHandlerRootView style={styles.wrap}>
      <View style={styles.head}>
        <Image source={HEADER_ICON} style={styles.headIcon} contentFit="contain" />
        <Text style={styles.title}>Crave</Text>
        <View style={styles.sep} />
        <View style={styles.prompt}>
          {saved != null && !pending && !failed && drag == null ? (
            <>
              <Ionicons name="checkmark-circle" size={16} color={colors.teal} />
              <Text style={styles.rated} numberOfLines={1}>{result ?? `Rated ${saved}/5`}</Text>
            </>
          ) : (
            <Text style={styles.promptText} numberOfLines={1}>{label}</Text>
          )}
        </View>
      </View>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View
          style={styles.row}
          onLayout={(e) => setW(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Crave. How much do you crave this?"
          accessibilityValue={{ min: 1, max: 5, now: saved ?? undefined, text: saved != null ? `${saved} of 5` : 'Not rated' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: 'Remove rating' }]}
          onAccessibilityAction={(e) => {
            const a = e.nativeEvent.actionName;
            if (a === 'increment') void commit(Math.min(5, (saved ?? 0) + 1));
            else if (a === 'decrement') void commit(saved != null && saved > 1 ? saved - 1 : null);
            else if (a === 'activate') void commit(null);
          }}>
          {ICONS.map((icon, i) => {
            const on = !counts && shown != null && i + 1 <= shown;
            const mine = !!counts && saved === i + 1;
            const active = drag === i + 1;
            return (
              <Animated.View key={i} style={[styles.cell, on && styles.cellOn, mine && styles.cellMine, { transform: [{ scale: scales[i] }] }, active && styles.cellActive]}>
                {counts ? (
                  <Animated.View pointerEvents="none" style={[styles.fill, { height: fills[i].interpolate({ inputRange: [0, 1], outputRange: [0, CELL_H - 3] }) }]} />
                ) : null}
                {active ? (
                  <Animated.View pointerEvents="none" style={[styles.rays, { opacity: rays }]}>
                    <View style={[styles.ray, { transform: [{ rotate: '-28deg' }] }]} />
                    <View style={[styles.ray, { height: 8 }]} />
                    <View style={[styles.ray, { transform: [{ rotate: '28deg' }] }]} />
                  </Animated.View>
                ) : null}
                <Animated.View style={active ? { transform: [{ translateY: bob }] } : undefined}>
                  <Image source={icon} style={styles.icon} contentFit="contain" />
                </Animated.View>
              </Animated.View>
            );
          })}
        </View>
      </GestureDetector>
      {counts ? (
        <View style={styles.shares}>
          {ICONS.map((_, i) => (
            <Text key={i} style={[styles.share, saved === i + 1 && styles.shareMine]}>{`${share(i)}%`}</Text>
          ))}
        </View>
      ) : (
        <View style={styles.trailBox} pointerEvents="none">
          {span > 6 ? (
            <Animated.View style={[styles.trail, { left: spanLeft, width: span, opacity: trailOpacity }]} />
          ) : null}
        </View>
      )}
      <View style={styles.ends}>
        <Text style={styles.end}>Not for me</Text>
        <Text style={styles.end}>Must try!</Text>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, backgroundColor: colors.white },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 24 },
  headIcon: { width: 24, height: 24 },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.navy },
  sep: { width: 1, height: 14, backgroundColor: colors.lightBlue },
  prompt: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  promptText: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted },
  rated: { fontFamily: fonts.bold, fontSize: 13, color: colors.navy },
  row: { flexDirection: 'row', gap: GAP, marginTop: 8, paddingTop: 6 },
  cell: {
    flex: 1,
    height: CELL_H,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.lightBlue,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellOn: { backgroundColor: colors.yellow, borderColor: colors.yellow },
  cellMine: { borderColor: colors.navy, borderWidth: 2 },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0, borderRadius: 12, backgroundColor: colors.yellow },
  shares: { flexDirection: 'row', gap: GAP, height: 16, marginTop: 0 },
  share: { flex: 1, textAlign: 'center', fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
  shareMine: { fontFamily: fonts.bold, color: colors.navy },
  cellActive: { zIndex: 2, shadowColor: colors.yellow, shadowOpacity: 0.55, shadowRadius: 9, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
  icon: { width: 40, height: 40 },
  rays: { position: 'absolute', top: -9, flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  ray: { width: 3, height: 6, borderRadius: 2, backgroundColor: colors.yellow },
  // Room for the golden curve is always reserved, so nothing jumps when a swipe starts or ends.
  trailBox: { height: 14, marginTop: 2 },
  trail: {
    position: 'absolute',
    top: 0,
    height: 12,
    borderBottomWidth: 3,
    borderBottomColor: colors.yellow,
    borderBottomLeftRadius: 40,
    borderBottomRightRadius: 40,
  },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  end: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.muted },
});
