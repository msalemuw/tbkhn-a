import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

// A light tap under the finger when something is liked, saved or posted. It needs the native part that only the 1.0.3 store build
// carries, so the module is only loaded when it exists (an older install just stays silent instead of closing). Never blocks a screen.
const present = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoHaptics');

export function tick() {
  if (!present) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const H = require('expo-haptics') as typeof import('expo-haptics');
    void H.impactAsync(H.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {
    // No tap; nothing else changes.
  }
}

export function done() {
  if (!present) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const H = require('expo-haptics') as typeof import('expo-haptics');
    void H.notificationAsync(H.NotificationFeedbackType.Success).catch(() => {});
  } catch {
    // No tap; nothing else changes.
  }
}

// A slightly firmer tap for the top of a scale (Crave level 5).
export function bump() {
  if (!present) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const H = require('expo-haptics') as typeof import('expo-haptics');
    void H.impactAsync(H.ImpactFeedbackStyle.Medium).catch(() => {});
  } catch {
    // No tap; nothing else changes.
  }
}
