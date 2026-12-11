import { forwardRef, useRef, type ReactNode } from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

import { KEYBOARD_DONE_ID } from '@/lib/keyboard-id';
import { isRTL, tr } from '@/lib/i18n';
import { track } from '@/lib/track';

// Drop-in Text and TextInput that show Arabic when the app is in Arabic: any plain string is looked up in src/lib/ar.ts
// (and src/lib/ar-patterns.ts for strings with numbers or names in them). Unknown text stays as written.
function translate(children: ReactNode): ReactNode {
  if (typeof children === 'string') return tr(children);
  if (!Array.isArray(children)) return children;
  // "Comments · {n}" arrives as pieces: when all of them are text or numbers, translate the sentence as a whole.
  if (children.every((c) => typeof c === 'string' || typeof c === 'number')) return tr(children.join(''));
  return children.map((c) => (typeof c === 'string' ? tr(c) : c));
}

// verbatim: show the text as written (what members type, and pages that have their own language switch).
// In the Arabic (right-to-left) app every text starts on the right. React Native swaps left and right for text when the
// layout is right-to-left, so 'left' here means the start edge, which is the right-hand side on screen. Without this a
// text with no alignment of its own can land on the left, depending on the letters it starts with.
const START: TextProps['style'] = isRTL ? { textAlign: 'left' } : undefined;

// Phones set to large text would stretch every screen (profile, tab bar). Text still grows a little for readability, never enough to break the layout.
const MAX_SCALE = 1.2;

export function Text({ children, verbatim, style, ...rest }: TextProps & { verbatim?: boolean }) {
  return <RNText maxFontSizeMultiplier={MAX_SCALE} {...rest} style={START ? [START, style] : style}>{verbatim ? children : translate(children)}</RNText>;
}

export const TextInput = forwardRef<RNTextInput, TextInputProps>(function TextInput({ placeholder, accessibilityLabel, onFocus, onBlur, ...rest }, ref) {
  // Every text box records when it is entered and left, how long it was used and how many characters it holds (never what was typed).
  const since = useRef(0);
  const name = (accessibilityLabel ?? placeholder ?? 'text box').slice(0, 60);
  const chars = typeof rest.value === 'string' ? rest.value.length : null;
  return (
    <RNTextInput
      ref={ref}
      maxFontSizeMultiplier={MAX_SCALE}
      inputAccessoryViewID={KEYBOARD_DONE_ID}
      // A tall text box that grows with its text (no maximum height) must not capture the finger: on iPhone, dragging over it to scroll the
      // page was read as a tap and opened the keyboard. Boxes with a maximum height (chat, comments) keep their own scrolling.
      scrollEnabled={rest.multiline && !StyleSheet.flatten(rest.style)?.maxHeight ? false : undefined}
      {...rest}
      onFocus={(e) => {
        since.current = Date.now();
        track('tap', { type: 'field_focus', value: name });
        onFocus?.(e);
      }}
      onBlur={(e) => {
        track('tap', { type: 'field_blur', value: name, ms: since.current ? Date.now() - since.current : undefined, props: { chars } });
        onBlur?.(e);
      }}
      placeholder={placeholder ? tr(placeholder) : placeholder}
      accessibilityLabel={accessibilityLabel ? tr(accessibilityLabel) : accessibilityLabel}
    />
  );
});
