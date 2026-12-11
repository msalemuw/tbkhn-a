import { Children, forwardRef, isValidElement, type ReactNode } from 'react';
import { Pressable as RNPressable, type GestureResponderEvent, type PressableProps, type View } from 'react-native';

import { track } from '@/lib/track';

/** The first readable text inside a button (only looked up when it is pressed, never while drawing). */
function textOf(node: ReactNode, depth = 0): string {
  if (depth > 4) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  let out = '';
  Children.forEach(node, (c) => {
    if (out) return;
    if (isValidElement(c)) out = textOf((c.props as { children?: ReactNode }).children, depth + 1);
    else if (typeof c === 'string' || typeof c === 'number') out = String(c);
  });
  return out;
}

/**
 * The app's button. Works exactly like React Native's Pressable and also records every press ('tap') with the screen it
 * happened on, so we know which buttons people use. Pass trackAs to give a press a fixed name; otherwise the label or text is used.
 */
export const Pressable = forwardRef<View, PressableProps & { trackAs?: string }>(function Pressable({ onPress, trackAs, ...rest }, ref) {
  const handle = onPress
    ? (e: GestureResponderEvent) => {
        const text = typeof rest.children === 'function' ? '' : textOf(rest.children as ReactNode);
        const name = trackAs ?? rest.accessibilityLabel ?? rest.testID ?? text;
        track('tap', { type: 'button', value: (name || 'unnamed').slice(0, 60) });
        onPress(e);
      }
    : undefined;
  return <RNPressable ref={ref} onPress={handle} {...rest} />;
});
