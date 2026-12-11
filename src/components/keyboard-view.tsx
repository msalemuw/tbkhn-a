import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { AppState, Keyboard, KeyboardAvoidingView as RNKeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';

/**
 * KeyboardAvoidingView that survives the app going to the background with the keyboard open.
 * iOS can miss the "keyboard hidden" event then, leaving the form squeezed into a blank white screen on return.
 * So the keyboard is closed when the app leaves the foreground, and (only if it was open) the view is rebuilt when it comes back.
 *
 * While the keyboard is open it also shows a small "Done" button just above it, so the keyboard can always be closed with one tap.
 */
export function KeyboardAvoidingView({ children, ...props }: ComponentProps<typeof RNKeyboardAvoidingView>) {
  const [round, setRound] = useState(0);
  const hadKeyboard = useRef(false);
  // Distance from the bottom of this view up to the top of the open keyboard (null = keyboard closed).
  const [gap, setGap] = useState<number | null>(null);
  const box = useRef<View>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (hadKeyboard.current) setRound((n) => n + 1);
        hadKeyboard.current = false;
      } else {
        if (Keyboard.isVisible()) hadKeyboard.current = true;
        Keyboard.dismiss();
      }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      box.current?.measureInWindow((_x, y, _w, h) => setGap(Math.max(0, y + h - top)));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setGap(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <RNKeyboardAvoidingView key={round} {...props}>
      {children}
      {/* Invisible marker at this view's bottom edge, used to measure where the keyboard starts. */}
      <View ref={box} pointerEvents="none" style={styles.anchor} />
      {gap !== null ? (
        <Pressable onPress={() => Keyboard.dismiss()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close the keyboard" trackAs="keyboard_done" style={[styles.done, { bottom: gap + 8 }]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      ) : null}
    </RNKeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1 },
  done: { position: 'absolute', right: 14, backgroundColor: colors.teal, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 9, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  doneText: { fontFamily: fonts.bold, fontSize: 15, color: colors.navy },
});
