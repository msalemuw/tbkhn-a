import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { GrabHandle } from '@/components/grab-handle';
import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { Modal } from '@/components/tracked-modal';
import { colors, fonts } from '@/constants/theme';
import { fmtAgo } from '@/lib/format';
import { personName } from '@/lib/posts';
import type { StoryViewer } from '@/lib/stories';

/** Instagram-style list under your own story: who looked, who liked. `viewers` is null while loading. */
export function StoryViewersSheet({ visible, viewers, failed, likes, onClose }: { visible: boolean; viewers: StoryViewer[] | null; failed: boolean; likes: number; onClose: () => void }) {
  const likedCount = viewers ? viewers.filter((v) => v.liked).length : likes;
  return (
    <Modal name="story_viewers" visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <GrabHandle onClose={onClose} />
          <View style={styles.head}>
            <MaterialIcons name="visibility" size={18} color={colors.ink} />
            <Text style={styles.title}>{viewers ? viewers.length : 0} {viewers?.length === 1 ? 'view' : 'views'}</Text>
            <MaterialIcons name="favorite" size={16} color={colors.ink} style={{ marginLeft: 14 }} />
            <Text style={styles.title}>{likedCount} {likedCount === 1 ? 'like' : 'likes'}</Text>
          </View>
          {viewers === null && !failed ? <ActivityIndicator color={colors.ink} style={{ marginVertical: 24 }} /> : null}
          {failed ? <Text style={styles.empty}>We couldn’t load this. Try again in a moment.</Text> : null}
          {viewers && !viewers.length ? <Text style={styles.empty}>No views yet. They show up here as people watch.</Text> : null}
          <ScrollView style={{ maxHeight: 420 }}>
            {(viewers ?? []).map((v) => {
              const person = { id: v.viewer_id, username: v.username ?? '', display_name: v.display_name, avatar_path: v.avatar_path };
              return (
                <View key={v.viewer_id} style={styles.row}>
                  <Avatar person={person} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text verbatim style={styles.name}>{personName(person)}</Text>
                    <Text style={styles.when}>{fmtAgo(Date.parse(v.last_seen))}{v.looks > 1 ? ` · ${v.looks} looks` : ''}</Text>
                  </View>
                  {v.liked ? <MaterialIcons name="favorite" size={20} color={colors.teal} accessibilityLabel="Liked" /> : null}
                </View>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(40,48,58,.5)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  title: { fontFamily: fonts.extraBold, fontSize: 16, color: colors.ink },
  empty: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted, paddingVertical: 20, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  name: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  when: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted },
});
