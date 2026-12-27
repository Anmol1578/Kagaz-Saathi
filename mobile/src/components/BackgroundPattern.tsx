import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { COLORS } from "../constants/theme";

const WATERMARK_ICONS: Array<{
  name: keyof typeof Ionicons.glyphMap;
  top: `${number}%`;
  left?: `${number}%`;
  right?: `${number}%`;
  size: number;
  rotate: string;
}> = [
  // Organic staggered mosaic across left, center, and right (no straight columns)
  { name: "receipt-outline", top: "1.5%", left: "2%", size: 112, rotate: "-18deg" },
  { name: "cash-outline", top: "2%", left: "38%", size: 104, rotate: "-9deg" },
  { name: "bag-handle-outline", top: "6%", right: "28%", size: 86, rotate: "16deg" },
  { name: "flash-outline", top: "2%", right: "9%", size: 116, rotate: "19deg" },

  { name: "fast-food-outline", top: "10%", left: "8.5%", size: 94, rotate: "11deg" },
  { name: "wallet-outline", top: "14%", left: "1.5%", size: 74, rotate: "-22deg" },
  { name: "restaurant-outline", top: "13.5%", right: "11.5%", size: 102, rotate: "-16deg" },
  { name: "medkit-outline", top: "17.5%", right: "2.5%", size: 88, rotate: "15deg" },

  { name: "nutrition-outline", top: "20%", left: "3%", size: 118, rotate: "-12deg" },
  { name: "card-outline", top: "23%", left: "14%", size: 80, rotate: "18deg" },
  { name: "analytics-outline", top: "21%", right: "13%", size: 90, rotate: "-10deg" },
  { name: "mic-outline", top: "24.5%", right: "2%", size: 108, rotate: "20deg" },

  { name: "pricetag-outline", top: "29%", left: "10%", size: 86, rotate: "-20deg" },
  { name: "pizza-outline", top: "30%", right: "5%", size: 114, rotate: "-15deg" },
  { name: "basket-outline", top: "35.5%", right: "13.5%", size: 76, rotate: "12deg" },

  { name: "document-text-outline", top: "39%", left: "4%", size: 110, rotate: "16deg" },
  { name: "storefront-outline", top: "42%", left: "13.5%", size: 84, rotate: "-14deg" },
  { name: "calendar-outline", top: "40.5%", left: "47%", size: 96, rotate: "9deg" },
  { name: "alarm-outline", top: "46%", right: "12%", size: 82, rotate: "-18deg" },

  { name: "water-outline", top: "49%", left: "9.5%", size: 92, rotate: "-11deg" },
  { name: "home-outline", top: "53%", left: "2%", size: 112, rotate: "17deg" },
  { name: "bag-outline", top: "51%", right: "4.5%", size: 88, rotate: "-21deg" },
  { name: "receipt-outline", top: "56%", right: "13%", size: 104, rotate: "13deg" },

  { name: "fast-food-outline", top: "59%", left: "4%", size: 82, rotate: "20deg" },
  { name: "wallet-outline", top: "63%", left: "12.5%", size: 114, rotate: "-15deg" },
  { name: "sparkles-outline", top: "61%", left: "51%", size: 90, rotate: "-8deg" },
  { name: "cart-outline", top: "62%", right: "2%", size: 108, rotate: "16deg" },
  { name: "cash-outline", top: "67%", right: "11%", size: 78, rotate: "-19deg" },

  { name: "pie-chart-outline", top: "70%", left: "2%", size: 106, rotate: "-13deg" },
  { name: "restaurant-outline", top: "74%", left: "10%", size: 86, rotate: "18deg" },
  { name: "scan-outline", top: "73%", right: "5%", size: 116, rotate: "-12deg" },
  { name: "volume-high-outline", top: "77%", right: "13%", size: 84, rotate: "15deg" },

  { name: "language-outline", top: "81%", left: "4.5%", size: 110, rotate: "14deg" },
  { name: "shield-checkmark-outline", top: "83%", left: "46%", size: 98, rotate: "10deg" },
  { name: "nutrition-outline", top: "88%", right: "11.5%", size: 92, rotate: "20deg" },
  { name: "bag-handle-outline", top: "92%", left: "3%", size: 100, rotate: "-14deg" },
  { name: "flash-outline", top: "94%", right: "4%", size: 96, rotate: "15deg" },
];

export function BackgroundPattern() {
  return (
    <View style={styles.layer} pointerEvents="none">
      {WATERMARK_ICONS.map((icon, idx) => (
        <View
          key={`${icon.name}-${idx}`}
          style={[
            styles.iconWrap,
            {
              top: icon.top,
              left: icon.left,
              right: icon.right,
              transform: [{ rotate: icon.rotate }],
            },
          ]}
        >
          <Ionicons name={icon.name} size={icon.size} color={COLORS.accent} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
    zIndex: 0,
  },
  iconWrap: {
    position: "absolute",
    opacity: 0.11,
  },
});
