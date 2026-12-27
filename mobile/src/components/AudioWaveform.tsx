import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

interface AudioWaveformProps {
  color?: string;
  size?: number;
}

const DELAYS = [0, 140, 280, 110];
const BASE_HEIGHTS = [0.42, 0.92, 0.6, 0.8];

export function AudioWaveform({ color = "#FFFFFF", size = 14 }: AudioWaveformProps) {
  const scales = useRef(BASE_HEIGHTS.map(() => new Animated.Value(0.35))).current;

  useEffect(() => {
    const animations = scales.map((anim, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(DELAYS[i]),
          Animated.timing(anim, {
            toValue: BASE_HEIGHTS[i],
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
          Animated.timing(anim, {
            toValue: 0.25,
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
        ]),
      ),
    );
    animations.forEach((a) => a.start());
    return () => {
      animations.forEach((a) => a.stop());
    };
  }, [scales]);

  return (
    <View style={[styles.row, { height: size }]}>
      {scales.map((anim, idx) => (
        <Animated.View
          key={idx}
          style={[
            styles.bar,
            {
              backgroundColor: color,
              height: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [2, size],
              }),
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2.5,
  },
  bar: {
    width: 2.5,
    borderRadius: 99,
  },
});
