import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { ui } from '@/constants/theme';

// A post-shaped placeholder that gently pulses while the feed loads, so Home never opens on a blank page.
export function FeedSkeleton() {
  const [pulse] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View accessibilityLabel="Loading" accessibilityRole="progressbar">
      {[0, 1].map((i) => (
        <Animated.View key={i} style={[styles.card, { opacity: pulse }]}>
          <View style={styles.head}>
            <View style={styles.avatar} />
            <View style={{ gap: 6 }}>
              <View style={[styles.bar, { width: 110 }]} />
              <View style={[styles.bar, { width: 70, height: 10 }]} />
            </View>
          </View>
          <View style={styles.photo} />
          <View style={[styles.bar, { width: '70%', marginTop: 12 }]} />
        </Animated.View>
      ))}
    </View>
  );
}

const GREY = 'rgba(1,49,62,0.08)';
const styles = StyleSheet.create({
  card: { backgroundColor: ui.card, borderRadius: 22, borderWidth: 1, borderColor: ui.border, marginHorizontal: 14, marginTop: 14, padding: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: GREY },
  bar: { height: 12, borderRadius: 6, backgroundColor: GREY },
  photo: { aspectRatio: 1, marginTop: 10, marginHorizontal: -14, backgroundColor: GREY },
});
