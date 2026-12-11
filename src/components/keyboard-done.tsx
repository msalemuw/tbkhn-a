import { InputAccessoryView, Keyboard, Platform, StyleSheet, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { KEYBOARD_DONE_ID } from '@/lib/keyboard-id';

/** Every text box shows this bar above the iPhone keyboard (see TextInput in components/text), so the keyboard can always be closed with one tap. */

export function KeyboardDoneBar() {
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={KEYBOARD_DONE_ID}>
      <View style={styles.bar}>
        <Pressable onPress={() => Keyboard.dismiss()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close the keyboard" trackAs="keyboard_done" style={styles.btn}>
          <Text style={styles.text}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: colors.cream, borderTopWidth: 1, borderTopColor: colors.line, paddingHorizontal: 8 },
  btn: { paddingHorizontal: 14, paddingVertical: 11 },
  text: { fontFamily: fonts.bold, fontSize: 16, color: colors.teal },
});
