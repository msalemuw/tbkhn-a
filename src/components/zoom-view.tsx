import { useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

// Pinch to zoom, like Instagram: two fingers zoom into the photo and it glides back by itself the moment the fingers lift.
// Nothing is stored or changed. The still outer view catches the fingers; only the inner one is scaled.
export function ZoomView({ children }: { children: React.ReactNode }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const cx = useSharedValue(0);
  const cy = useSharedValue(0);
  cx.value = size.w / 2;
  cy.value = size.h / 2;

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      startX.value = e.focalX;
      startY.value = e.focalY;
    })
    .onUpdate((e) => {
      const s = Math.min(4, Math.max(1, e.scale));
      scale.value = s;
      // The point you first touched stays under your fingers, even as they move.
      tx.value = e.focalX - startX.value + (1 - s) * (startX.value - cx.value);
      ty.value = e.focalY - startY.value + (1 - s) * (startY.value - cy.value);
    })
    .onFinalize(() => {
      scale.value = withTiming(1, { duration: 220 });
      tx.value = withTiming(0, { duration: 220 });
      ty.value = withTiming(0, { duration: 220 });
    });

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));

  return (
    <GestureHandlerRootView style={{ zIndex: 5 }}>
      <GestureDetector gesture={pinch}>
        <View onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          <Animated.View style={style}>{children}</Animated.View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
