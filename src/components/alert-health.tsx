import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { t } from '@/lib/i18n';
import { useLive } from '@/lib/live';
import { type AlertHealth, checkAlerts } from '@/lib/push';
import { Pressable } from '@/components/pressable';

/**
 * Tells a member when their phone will not make a sound for new alerts: notifications refused, or sounds turned off.
 * (The silent switch and Do Not Disturb cannot be read by an app, so the test alert in Settings is how to check them.)
 */
export function useAlertHealth(): AlertHealth {
  const [health, setHealth] = useState<AlertHealth>('ok');
  const check = useCallback(() => {
    checkAlerts().then(setHealth, () => {});
  }, []);
  useLive(check);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [check]);
  return health;
}

/** True when this phone will not make a sound (or not show anything) for new alerts. The bell in the header shows a slash then. */
export function alertsMuted(h: AlertHealth): boolean {
  return h === 'off' || h === 'silent';
}

/** `calm` = light blue instead of yellow (used inside Notifications, where the bell takes you). */
export function AlertHealthNotice({ calm }: { calm?: boolean }) {
  const health = useAlertHealth();
  if (!alertsMuted(health)) return null;
  const title = health === 'off' ? t('Notifications are off on this phone') : t('Notification sounds are off on this phone');
  const sub = health === 'off' ? t('You will not be told about new messages. Tap to turn them on.') : t('New messages will not ring. Tap to turn sounds on.');
  return (
    <Pressable style={[styles.bar, calm && styles.calm]} onPress={() => Linking.openSettings()} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}>
      <View style={styles.icon}>
        <MaterialIcons name="notifications-off" size={22} color={colors.navy} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.sub}>{sub}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.yellow, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, marginHorizontal: 16, marginVertical: 8 },
  calm: { backgroundColor: colors.lightBlue },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  title: { fontFamily: fonts.extraBold, fontSize: 14.5, color: colors.navy },
  sub: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.navy },
});
