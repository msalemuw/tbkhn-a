import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { AppState, Keyboard, KeyboardAvoidingView as RNKeyboardAvoidingView, Platform, StyleSheet, TextInput, findNodeHandle, type GestureResponderEvent } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';

// Set by the mounted keyboard view: rebuilds its screen, which always hides a keyboard that refuses to close.
let rebuild: (() => void) | null = null;

/**
 * Closes the keyboard. If it is still showing a moment later (iOS sometimes loses track of which box is typing, so a normal close does nothing),
 * the screen's boxes are rebuilt, which makes iOS drop the keyboard for certain.
 */
export function closeKeyboard() {
  const before = focusedInputTag();
  Keyboard.dismiss();
  setTimeout(() => {
    // Only when the keyboard is still up and the typing box is the same one (or none): if someone tapped another box meanwhile, leave it be.
    if (Keyboard.isVisible() && focusedInputTag() === before) rebuild?.();
  }, 250);
}

/** The native id of the box that is being typed in (null = none). */
function focusedInputTag() {
  const f = TextInput.State.currentlyFocusedInput();
  return f ? findNodeHandle(f as never) : null;
}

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
  // Height of the open keyboard from the bottom of the screen (null = keyboard closed).
  const [kb, setKb] = useState<number | null>(null);
  // Screens keep the phone's bottom margin (home bar) below their content, so the keyboard starts that much lower than this view's bottom edge.
  const { bottom: homeBar } = useSafeAreaInsets();
  // A tap (not a scroll) anywhere outside the typing box closes the keyboard, same as the Done button.
  const down = useRef<{ x: number; y: number; focused: number | null } | null>(null);
  const onTouchStart = (e: GestureResponderEvent) => {
    down.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, focused: focusedInputTag() };
  };
  const onTouchEnd = (e: GestureResponderEvent) => {
    const d = down.current;
    down.current = null;
    if (!d || d.focused === null) return;
    if (Math.abs(e.nativeEvent.pageX - d.x) > 10 || Math.abs(e.nativeEvent.pageY - d.y) > 10) return;
    if (Number(e.nativeEvent.target) === d.focused) return;
    // Tapping another typing box moves the cursor there, so only close if nothing took focus.
    setTimeout(() => {
      if (focusedInputTag() === d.focused) closeKeyboard();
    }, 80);
  };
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
    rebuild = () => setRound((n) => n + 1);
    return () => {
      rebuild = null;
    };
  }, []);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <RNKeyboardAvoidingView key={round} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} {...props}>
      {children}
      {kb !== null ? (
        <Pressable onPress={closeKeyboard} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close the keyboard" trackAs="keyboard_done" style={[styles.done, { bottom: Math.max(8, kb - (Platform.OS === 'ios' ? homeBar : 0) + 8) }]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      ) : null}
    </RNKeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  done: { position: 'absolute', right: 14, backgroundColor: colors.teal, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 9, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  doneText: { fontFamily: fonts.bold, fontSize: 15, color: colors.navy },
});
