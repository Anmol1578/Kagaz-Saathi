import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  Image,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
  useWindowDimensions,
} from "react-native";
import { COLORS, FONTS } from "../constants/theme";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const FAQ_ITEMS = [
  {
    q: "What does KagazSaathi actually do?",
    a: "It reads your English bills, UPI receipts, and notices using Sarvam Vision and Sarvam 105B, pulls out the exact amount, due date, and late fee, and speaks a simple summary in your language.",
  },
  {
    q: "Which languages are supported for voice summaries?",
    a: "You can switch between Hindi, Tamil, Telugu, Bengali, and Marathi at any time. Mayura translates the explanation and Bulbul v4-Flash streams natural MP3 audio with playback speed controls.",
  },
  {
    q: "Where are my bills and expense records stored?",
    a: "Your ledger, monthly budget, and preferences stay locally on your device via AsyncStorage. Uploaded files are only sent to the backend for one-time extraction and are never stored permanently.",
  },
  {
    q: "What if I do not have a PDF or photo of a bill?",
    a: "You can type details manually with custom categories, paste SMS alert text directly, or tap one of the instant demo bills to try the tracker and voice player right away.",
  },
  {
    q: "How do payment reminders help avoid late fees?",
    a: "In the Reminders section, every unpaid bill from your ledger lets you pick a custom date and time for a local notification—plus a 5-second test alert so you can verify it before your due date.",
  },
  {
    q: "Can I add daily expenses just by speaking?",
    a: "Yes. Tap the circular mic button under Add or scan a bill, say your items in Hindi, Hinglish, or your regional language (for example, 'Milk 36 ka, Biscuit 10 ka' or '40 का नमकीन'), and KagazSaathi splits each item into your ledger and confirms politely by voice.",
  },
  {
    q: "How does 'Ask About My Bills' work?",
    a: "Inside the Total spent card, you can type any question in English, Hindi, or Hinglish—like 'Which bill is due first?' or 'konsa bill 10k se upper ka hai?'. Sarvam 105B checks your exact ledger figures and speaks the answer in your chosen language.",
  },
];

export function FaqSection() {
  const { width } = useWindowDimensions();
  const isWide = width >= 768;
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  function toggle(index: number) {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenIndex((prev) => (prev === index ? null : index));
  }

  return (
    <View style={[styles.container, isWide && styles.containerWide]}>
      <View style={[styles.leftCol, isWide && styles.leftColWide]}>
        <Text style={[styles.title, isWide && styles.titleWide]}>
          Frequently Asked Questions
        </Text>
        {isWide && (
          <Image
            source={require("../../assets/kagazsaathi-faq-logo.png")}
            style={styles.faqLogoWide}
            resizeMode="contain"
            accessibilityLabel="KagazSaathi — Scan, Speak, Save"
          />
        )}
      </View>

      <View style={[styles.rightCol, isWide && styles.rightColWide]}>
        {FAQ_ITEMS.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <View
              key={item.q}
              style={[styles.row, idx === 0 && styles.rowFirst]}
            >
              <Pressable
                onPress={() => toggle(idx)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                style={styles.trigger}
              >
                <Text
                  style={[styles.question, isOpen && styles.questionOpen]}
                >
                  {item.q}
                </Text>
                <Ionicons
                  name={isOpen ? "remove-outline" : "add-outline"}
                  size={20}
                  color={isOpen ? COLORS.accent : COLORS.muted}
                />
              </Pressable>
              {isOpen && <Text style={styles.answer}>{item.a}</Text>}
            </View>
          );
        })}
        {!isWide && (
          <Image
            source={require("../../assets/kagazsaathi-faq-logo.png")}
            style={styles.faqLogoMobile}
            resizeMode="contain"
            accessibilityLabel="KagazSaathi — Scan, Speak, Save"
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    paddingVertical: 8,
  },
  containerWide: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 48,
    paddingVertical: 28,
  },
  leftCol: {
    width: "100%",
  },
  leftColWide: {
    width: "40%",
    paddingRight: 16,
  },
  title: {
    color: COLORS.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "600",
    fontFamily: FONTS.display,
    letterSpacing: -0.6,
  },
  titleWide: {
    fontSize: 48,
    lineHeight: 54,
    letterSpacing: -1.2,
  },
  faqLogoWide: {
    width: 220,
    height: 150,
    marginTop: 28,
  },
  faqLogoMobile: {
    width: 170,
    height: 116,
    marginTop: 18,
    alignSelf: "center",
  },
  rightCol: {
    width: "100%",
  },
  rightColWide: {
    flex: 1,
  },
  row: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  rowFirst: {
    borderTopWidth: 0,
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
    paddingVertical: 14,
    minHeight: 46,
  },
  question: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 15.5,
    lineHeight: 22,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  questionOpen: {
    color: COLORS.accent,
    fontWeight: "600",
  },
  answer: {
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 22,
    fontFamily: FONTS.body,
    paddingBottom: 20,
    paddingRight: 28,
  },
});
