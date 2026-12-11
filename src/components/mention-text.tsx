import { router } from 'expo-router';
import { type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/text';
import { colors, fonts } from '@/constants/theme';
import { profileIdOf, splitMentions } from '@/lib/mentions';

/** Text the member wrote, with every @username shown bold and tappable (opens that profile). */
export function MentionText({ children, style, numberOfLines }: { children: string; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const pieces = splitMentions(children);
  return (
    <Text verbatim style={style} numberOfLines={numberOfLines}>
      {pieces.map((p, i) =>
        p.username ? (
          <Text
            key={i}
            verbatim
            style={{ fontFamily: fonts.bold, color: colors.teal }}
            onPress={() => {
              void profileIdOf(p.username!).then((id) => {
                if (id) router.push(`/cook/${id}`);
              });
            }}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}
