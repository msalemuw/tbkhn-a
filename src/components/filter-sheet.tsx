import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import type { ImageSourcePropType } from 'react-native';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { GrabHandle } from '@/components/grab-handle';
import { PrimaryButton } from '@/components/form';
import { colors, fonts } from '@/constants/theme';
import { Pressable } from '@/components/pressable';
import { Modal } from '@/components/tracked-modal';

export type FilterRow = { key: string; icon: React.ComponentProps<typeof MaterialIcons>['name']; label: string; on: boolean; onPress: () => void };
/** A `radio` section lets exactly one row be picked (like a sort order); it takes no part in Select all / Clear all.
 *  A `dim` section is greyed out and left alone (it does not count for Select all or "tick at least one"); `dim` is the note shown under its label. */
export type FilterSection = { label: string; rows: FilterRow[]; radio?: boolean; dim?: string };
/** One-tap choices shown as chips at the top, exactly one picked (like Instagram's or Talabat's quick filters). */
/** A row of photo tiles (one pick), such as the food type. */
export type FilterPhotos = { label: string; items: { key: string; label: string; photo?: ImageSourcePropType; emoji: string; on: boolean; onPress: () => void }[] };
export type FilterChip = { key: string; label: string; icon: React.ComponentProps<typeof MaterialIcons>['name']; on: boolean; onPress: () => void };

/** Checklist sheet used by the Home feed filter and the Menu filter: sections of checkable rows and an Apply button. */
export function FilterSheet({
  visible,
  title,
  sub,
  chips,
  chipsLabel,
  sections,
  onClose,
  onSelectAll,
  onClearAll,
  applyLabel,
  photos,
}: {
  visible: boolean;
  title: string;
  sub: string;
  chips?: FilterChip[];
  /** Small caption above the chips, for example WHAT TO SHOW. */
  chipsLabel?: string;
  sections: FilterSection[];
  onClose: () => void;
  /** When given, a "Select all" / "Clear all" link sits above the list. */
  onSelectAll?: () => void;
  onClearAll?: () => void;
  /** The Apply button's words; with a result count it reads like "Show 12 posts". */
  applyLabel?: string;
  photos?: FilterPhotos;
}) {
  const { height } = useWindowDimensions();
  const rows = sections.filter((s) => !s.radio && !s.dim).flatMap((s) => s.rows);
  const allOn = rows.length > 0 && rows.every((r) => r.on);
  const noneOn = rows.length > 0 && rows.every((r) => !r.on);
  const bulk = allOn ? onClearAll : onSelectAll;
  return (
    <Modal name="feed_filter" visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <GrabHandle onClose={onClose} />
          <View style={styles.head}>
            <Text style={styles.title}>{title}</Text>
            {onSelectAll && onClearAll && rows.length ? (
              <Pressable onPress={bulk} accessibilityRole="button" hitSlop={10}>
                <Text style={styles.bulkText}>{allOn ? 'Clear all' : 'Select all'}</Text>
              </Pressable>
            ) : null}
          </View>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
          {chips?.length ? (
            <View>
              {chipsLabel ? <Text style={styles.label}>{chipsLabel}</Text> : null}
              <View style={styles.chips}>
                {chips.map((c) => (
                  <Pressable key={c.key} style={[styles.chip, c.on && styles.chipOn]} onPress={c.onPress} accessibilityRole="radio" accessibilityState={{ selected: c.on }}>
                    <MaterialIcons name={c.icon} size={18} color={c.on ? colors.navy : colors.white} />
                    <Text style={[styles.chipText, c.on && styles.chipTextOn]} maxFontSizeMultiplier={1.15}>{c.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: Math.round(height * 0.6) }} showsVerticalScrollIndicator>
            {sections.map((s) => (
              <View key={s.label} style={s.dim ? styles.dimmed : undefined} pointerEvents={s.dim ? 'none' : 'auto'}>
                <Text style={styles.label}>{s.label}</Text>
                {s.dim ? <Text style={styles.dimNote}>{s.dim}</Text> : null}
                {s.rows.map((r) => (
                  <Row key={r.key} row={r} radio={s.radio} />
                ))}
              </View>
            ))}
            {photos?.items.length ? (
              <View>
                <Text style={styles.label}>{photos.label}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow}>
                  {photos.items.map((it) => (
                    <Pressable key={it.key} style={[styles.photoTile, it.on && styles.photoTileOn]} onPress={it.onPress} accessibilityRole="radio" accessibilityLabel={it.label} accessibilityState={{ selected: it.on }}>
                      {it.photo ? <Image source={it.photo} style={styles.photoImg} contentFit="cover" accessibilityIgnoresInvertColors /> : <Text verbatim style={styles.photoEmoji}>{it.emoji}</Text>}
                      <Text verbatim numberOfLines={2} style={styles.photoName}>{it.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </ScrollView>
          {noneOn && onSelectAll ? <Text style={styles.hint}>Tick at least one to see posts.</Text> : null}
          <PrimaryButton label={applyLabel ?? 'Apply'} onPress={onClose} disabled={noneOn && !!onSelectAll} style={{ marginTop: 16, marginBottom: 12 }} />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function Row({ row, radio }: { row: FilterRow; radio?: boolean }) {
  return (
    <Pressable style={styles.row} onPress={row.onPress} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={radio ? { selected: row.on } : { checked: row.on }}>
      <MaterialIcons name={row.icon} size={22} color={colors.teal} />
      <Text style={styles.rowText}>{row.label}</Text>
      <View style={[styles.box, row.on ? styles.boxOn : styles.boxOff]}>{row.on ? radio ? <View style={styles.dot} /> : <MaterialIcons name="check" size={16} color={colors.navy} /> : null}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(40,48,58,.5)' },
  sheet: { backgroundColor: colors.paper, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22 },
  title: { fontFamily: fonts.extraBold, fontSize: 17, color: colors.ink },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  bulkText: { fontFamily: fonts.bold, fontSize: 14, color: colors.teal },
  hint: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.navy },
  chipOn: { backgroundColor: colors.yellow },
  chipText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.white },
  chipTextOn: { color: colors.navy },
  photoRow: { gap: 8, paddingTop: 8, paddingBottom: 4 },
  photoTile: { width: 100, alignItems: 'center', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.line, borderRadius: 14, overflow: 'hidden' },
  photoTileOn: { borderColor: colors.teal, backgroundColor: colors.cream },
  photoImg: { width: '100%', height: 64 },
  photoEmoji: { fontSize: 30, height: 64, lineHeight: 64 },
  photoName: { fontFamily: fonts.semiBold, fontSize: 12.5, lineHeight: 16, minHeight: 40, textAlign: 'center', color: colors.ink, paddingVertical: 6, paddingHorizontal: 6 },
  dimmed: { opacity: 0.4 },
  dimNote: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.muted, marginTop: 4 },
  label: { fontFamily: fonts.extraBold, fontSize: 10.5, letterSpacing: 0.6, color: colors.muted, marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowText: { flex: 1, fontFamily: fonts.bold, fontSize: 15.5, color: colors.ink },
  box: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.teal },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.navy },
  boxOff: { borderWidth: 1.5, borderColor: colors.line },
});
