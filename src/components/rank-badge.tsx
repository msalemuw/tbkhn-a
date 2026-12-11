import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { fonts, ui } from '@/constants/theme';
import type { Badge } from '@/lib/rankings';
import { Pressable } from '@/components/pressable';

function open(id: string) {
  router.push({ pathname: '/community/[id]', params: { id } });
}

/** Rank pill: "#1 · Mohandeseen" (most liked in that community). Tap opens the community. */
export function RankBadge({ badge }: { badge: Badge }) {
  const label = `#${badge.rank} · ${badge.community}`;
  return (
    <Pressable style={styles.pill} onPress={() => open(badge.communityId)} accessibilityRole="button" accessibilityLabel={label}>
      <MaterialIcons name="favorite" size={13} color={ui.deepTeal} />
      <Text style={styles.text} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** A profile's ranks: communities with the same rank share one pill on one line, "#1 · Ahly Club · Ballah"; each name opens its community. */
export function RankBadges({ badges }: { badges: Badge[] }) {
  const byRank = new Map<number, Badge[]>();
  for (const b of badges) byRank.set(b.rank, [...(byRank.get(b.rank) ?? []), b]);
  return (
    <>
      {[...byRank.entries()].sort((a, b) => a[0] - b[0]).map(([rank, list]) =>
        list.length === 1 ? (
          <RankBadge key={rank} badge={list[0]} />
        ) : (
          <View key={rank} style={[styles.pill, styles.pillWrap]} accessibilityLabel={`#${rank} · ${list.map((b) => b.community).join(' · ')}`}>
            <MaterialIcons name="favorite" size={13} color={ui.deepTeal} style={styles.heart} />
            {/* No one-line limit: a long list continues on the next line instead of being cut with "...". */}
            <Text style={styles.text}>
              {`#${rank}`}
              {list.map((b) => (
                <Text key={b.communityId} onPress={() => open(b.communityId)} style={styles.text}>
                  {` · ${b.community}`}
                </Text>
              ))}
            </Text>
          </View>
        ),
      )}
    </>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: ui.mint, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, maxWidth: '100%' },
  pillWrap: { alignItems: 'flex-start', borderRadius: 16, paddingVertical: 5 },
  heart: { marginTop: 1 },
  text: { fontFamily: fonts.bold, fontSize: 11, color: ui.deep, flexShrink: 1 },
});
