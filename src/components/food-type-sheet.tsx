import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GrabHandle } from '@/components/grab-handle';
import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { Modal } from '@/components/tracked-modal';
import { FOOD_PHOTOS } from '@/constants/food-photos';
import { colors, fonts } from '@/constants/theme';
import { fetchTastes, type Taste } from '@/lib/tastes';

/** Pick (or clear) the food type of one of your posts. Same fixed list and photos as the food-taste picker. */
type Props = { visible: boolean; current: string | null; onClose: () => void; onSave: (key: string | null) => Promise<void> };

export function FoodTypeSheet({ visible, current, onClose, onSave }: Props) {
  return (
    <Modal name="food_type" visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible ? <Body current={current} onClose={onClose} onSave={onSave} /> : null}
    </Modal>
  );
}

// Mounted fresh each time the sheet opens, so it always starts from the post's current food type.
function Body({ current, onClose, onSave }: Omit<Props, 'visible'>) {
  const [tastes, setTastes] = useState<Taste[]>([]);
  const [pick, setPick] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchTastes().then(setTastes).catch(() => setError('We couldn’t load the food types. Try again.'));
  }, []);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(pick);
    } catch {
      setError('We couldn’t save. Check your connection and try again.');
    }
    setBusy(false);
  }

  return (
    <>
      <View style={styles.root}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <GrabHandle onClose={onClose} />
          <Text style={styles.title}>Food type</Text>
          <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={styles.grid}>
            {tastes.map((t) => {
              const on = pick === t.key;
              return (
                <Pressable key={t.key} style={[styles.tile, on && styles.tileOn]} onPress={() => setPick(on ? null : t.key)} accessibilityRole="radio" accessibilityLabel={t.label} accessibilityState={{ selected: on }}>
                  {FOOD_PHOTOS[t.key] ? <Image source={FOOD_PHOTOS[t.key]} style={styles.photo} contentFit="cover" accessibilityIgnoresInvertColors /> : <Text verbatim style={styles.emoji}>{t.emoji}</Text>}
                  <Text verbatim numberOfLines={2} style={styles.name}>{t.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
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
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(40,48,58,.5)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingBottom: 12 },
  title: { fontFamily: fonts.extraBold, fontSize: 16, color: colors.ink, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '31.5%', flexGrow: 1, alignItems: 'center', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.line, borderRadius: 14, overflow: 'hidden' },
  tileOn: { borderColor: colors.teal, backgroundColor: colors.cream },
  photo: { width: '100%', height: 70 },
  emoji: { fontSize: 30, height: 70, lineHeight: 70 },
  name: { fontFamily: fonts.semiBold, fontSize: 12.5, lineHeight: 16, minHeight: 40, textAlign: 'center', color: colors.ink, paddingVertical: 6, paddingHorizontal: 6 },
  error: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink, marginTop: 8 },
  row: { flexDirection: 'row', gap: 12, marginTop: 14 },
  cancel: { flex: 1, alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingVertical: 13 },
  cancelText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
  save: { flex: 1, alignItems: 'center', borderRadius: 14, backgroundColor: colors.teal, paddingVertical: 13 },
  saveText: { fontFamily: fonts.extraBold, fontSize: 15, color: colors.navy },
});
