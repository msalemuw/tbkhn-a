import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { personName } from '@/lib/posts';
import { completeMention, mentionCandidates, typingMention } from '@/lib/mentions';
import type { FoundCook } from '@/lib/cooks';
import { Pressable } from '@/components/pressable';

/** A strip of people shown while a member types "@" and some letters at the end of a text; tapping one completes the tag. */
export function MentionSuggest({ text, me, onChange }: { text: string; me: string | null; onChange: (next: string) => void }) {
  const typed = typingMention(text);
  const [found, setFound] = useState<{ q: string; list: FoundCook[] } | null>(null);

  useEffect(() => {
    if (typed === null || !me) return;
    let alive = true;
    const t = setTimeout(() => {
      mentionCandidates(typed, me).then(
        (list) => alive && setFound({ q: typed, list }),
        () => alive && setFound({ q: typed, list: [] }),
      );
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [typed, me]);

  if (typed === null || !found || found.q !== typed || !found.list.length) return null;
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.content}>
      {found.list.map((c) => (
        <Pressable key={c.id} style={styles.chip} onPress={() => onChange(completeMention(text, c.username!))} accessibilityRole="button" accessibilityLabel={`Tag ${personName(c)}`}>
          <Text verbatim style={styles.name} numberOfLines={1}>{personName(c)}</Text>
          <Text verbatim style={styles.handle} numberOfLines={1}>{`@${c.username}`}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0, marginTop: 6 },
  content: { gap: 8, paddingRight: 8 },
  chip: { backgroundColor: colors.cream, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, maxWidth: 180 },
  name: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink },
  handle: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.muted },
});
