import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { AppState, Keyboard, KeyboardAvoidingView as RNKeyboardAvoidingView, Platform, StyleSheet, TextInput, View, findNodeHandle, type GestureResponderEvent } from 'react-native';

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
  Keyboard.dismiss();
  setTimeout(() => {
    if (Keyboard.isVisible()) rebuild?.();
  }, 250);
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
  // Distance from the bottom of this view up to the top of the open keyboard (null = keyboard closed).
  const [gap, setGap] = useState<number | null>(null);
  const box = useRef<View>(null);
  const pill = useRef<View>(null);
  // Where the keyboard starts on the screen, and how many times the button has been nudged to sit on it.
  const kbTop = useRef(0);
  const nudges = useRef(0);
  // A tap (not a scroll) anywhere outside the typing box closes the keyboard, same as the Done button.
  const down = useRef<{ x: number; y: number; focused: number | null } | null>(null);
  const focusedTag = () => {
    const f = TextInput.State.currentlyFocusedInput();
    return f ? findNodeHandle(f as never) : null;
  };
  const onTouchStart = (e: GestureResponderEvent) => {
    down.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, focused: focusedTag() };
  };
  const onTouchEnd = (e: GestureResponderEvent) => {
    const d = down.current;
    down.current = null;
    if (!d || d.focused === null) return;
    if (Math.abs(e.nativeEvent.pageX - d.x) > 10 || Math.abs(e.nativeEvent.pageY - d.y) > 10) return;
    if (Number(e.nativeEvent.target) === d.focused) return;
    // Tapping another typing box moves the cursor there, so only close if nothing took focus.
    setTimeout(() => {
      if (focusedTag() === d.focused) closeKeyboard();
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
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      kbTop.current = top;
      nudges.current = 0;
      box.current?.measureInWindow((_x, y, _w, h) => setGap(Math.max(0, y + h - top)));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setGap(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Whatever the screen's own margins are, measure where the button really is and move it until its bottom sits 8 points above the keyboard.
  const fitPill = () => {
    pill.current?.measureInWindow((_x, y, _w, h) => {
      const off = y + h - (kbTop.current - 8);
      if (Math.abs(off) > 2 && nudges.current < 6) {
        nudges.current += 1;
        setGap((g) => Math.max(0, (g ?? 0) + off));
      }
    });
  };
  return (
    <RNKeyboardAvoidingView key={round} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} {...props}>
      {children}
      {/* Invisible marker at this view's bottom edge, used to measure where the keyboard starts. */}
      <View ref={box} pointerEvents="none" style={styles.anchor} />
      {gap !== null ? (
        <Pressable ref={pill} onLayout={fitPill} onPress={closeKeyboard} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close the keyboard" trackAs="keyboard_done" style={[styles.done, { bottom: gap + 8 }]}>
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
