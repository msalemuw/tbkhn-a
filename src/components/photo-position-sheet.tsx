import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GrabHandle } from '@/components/grab-handle';
import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { Modal } from '@/components/tracked-modal';
import { colors, fonts } from '@/constants/theme';
import type { FeedPost } from '@/lib/feed';
import { mediaUrl } from '@/lib/posts';

type Focus = { x: number; y: number };
type Props = { post: FeedPost | null; onClose: () => void; onSave: (focus: Focus) => Promise<void> };

/** Move the photo inside its square frame (the feed and your profile grid show this part). Drag the photo, then Save. */
export function PhotoPositionSheet({ post, onClose, onSave }: Props) {
  return (
    <Modal name="photo_position" visible={post !== null} transparent animationType="slide" onRequestClose={onClose}>
      {post ? <Body post={post} onClose={onClose} onSave={onSave} /> : null}
    </Modal>
  );
}

// Mounted fresh each time the sheet opens, so it starts from the post's saved position.
function Body({ post, onClose, onSave }: { post: FeedPost; onClose: () => void; onSave: (focus: Focus) => Promise<void> }) {
  const { width } = useWindowDimensions();
  const size = Math.min(width - 44, 360);
  const [focus, setFocus] = useState<Focus>(post.media_focus?.[0] ?? { x: 0.5, y: 0.5 });
  const [aspect, setAspect] = useState<number>(post.media_aspect ?? 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uri = mediaUrl(post.media_path);

  // The responder is made once; `latest` carries the current frame size and photo shape into it.
  const latest = useRef({ size, aspect, focus });
  useEffect(() => {
    latest.current = { size, aspect, focus };
  });
  const start = useRef<Focus>(focus);
  // The handlers only read `latest` while a finger is moving, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        start.current = latest.current.focus;
      },
      onPanResponderMove: (_, g) => {
        const { size: s, aspect: a } = latest.current;
        // Only the long side of the photo can move inside the square; dragging the photo one way moves the frame the other way.
        const overflowY = a < 1 ? s / a - s : 0;
        const overflowX = a > 1 ? s * a - s : 0;
        const clamp = (n: number) => Math.min(1, Math.max(0, n));
        setFocus({
          x: overflowX ? clamp(start.current.x - g.dx / overflowX) : 0.5,
          y: overflowY ? clamp(start.current.y - g.dy / overflowY) : 0.5,
        });
      },
    }),
  );
  const movable = aspect !== 1;

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(focus);
    } catch {
      setError('We couldn’t save. Check your connection and try again.');
    }
    setBusy(false);
  }

  return (
    <View style={styles.root}>
      <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <GrabHandle onClose={onClose} />
        <Text style={styles.title}>Photo position</Text>
        <Text style={styles.sub}>{movable ? 'Drag the photo to choose what shows in the square.' : 'This photo is already a square.'}</Text>
        <View style={[styles.frame, { width: size, height: size }]} {...pan.panHandlers}>
          {uri ? (
            <Image
              source={{ uri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition={{ left: `${Math.round(focus.x * 100)}%`, top: `${Math.round(focus.y * 100)}%` }}
              onLoad={(e) => setAspect(e.source.width / e.source.height)}
              accessibilityIgnoresInvertColors
            />
          ) : null}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.row}>
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          <Pressable style={styles.save} onPress={save} disabled={busy} accessibilityRole="button">
            {busy ? <ActivityIndicator color={colors.navy} /> : <Text style={styles.saveText}>Save</Text>}
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(40,48,58,.5)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingBottom: 12, alignItems: 'stretch' },
  title: { fontFamily: fonts.extraBold, fontSize: 16, color: colors.ink },
  sub: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted, marginTop: 2, marginBottom: 12 },
  frame: { alignSelf: 'center', borderRadius: 14, overflow: 'hidden', backgroundColor: colors.cream },
  error: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink, marginTop: 8 },
  row: { flexDirection: 'row', gap: 12, marginTop: 14 },
  cancel: { flex: 1, alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingVertical: 13 },
  cancelText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  save: { flex: 1, alignItems: 'center', borderRadius: 14, backgroundColor: colors.teal, paddingVertical: 13 },
  saveText: { fontFamily: fonts.extraBold, fontSize: 15, color: colors.navy },
});
