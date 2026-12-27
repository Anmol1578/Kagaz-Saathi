import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { COLORS } from "../constants/theme";
import { analyzeBillFile, analyzeBillText } from "../services/api";
import {
  LANGUAGE_OPTIONS,
  SAMPLE_ELECTRICITY_BILL_TEXT,
  type BillAnalysis,
  type SupportedLanguage,
} from "../types/bill";

interface HomeScreenProps {
  selectedLanguage: SupportedLanguage;
  onSelectLanguage: (lang: SupportedLanguage) => void;
  onAnalysisComplete: (analysis: BillAnalysis) => void;
}

const LOADING_STEPS = [
  "Reading bill...",
  "Extracting amounts & due date...",
  "Preparing voice explanation...",
];

export function HomeScreen({
  selectedLanguage,
  onSelectLanguage,
  onAnalysisComplete,
}: HomeScreenProps) {
  const [loadingStep, setLoadingStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<(() => Promise<void>) | null>(
    null,
  );

  async function runPipeline(task: () => Promise<BillAnalysis>) {
    setError(null);
    setLoadingStep(0);

    const timer1 = setTimeout(() => setLoadingStep(1), 650);
    const timer2 = setTimeout(() => setLoadingStep(2), 1400);

    try {
      const result = await task();
      onAnalysisComplete(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach KagazSaathi server. Check your connection.",
      );
    } finally {
      clearTimeout(timer1);
      clearTimeout(timer2);
      setLoadingStep(null);
    }
  }

  async function handleTakePhoto() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError("Camera permission is needed to scan your bill.");
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.85,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const action = () =>
      runPipeline(() =>
        analyzeBillFile(
          asset.uri,
          asset.fileName ?? "bill-photo.jpg",
          asset.mimeType ?? "image/jpeg",
          selectedLanguage,
        ),
      );
    setLastAction(() => action);
    await action();
  }

  async function handleUploadDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ["image/*", "application/pdf"],
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const action = () =>
      runPipeline(() =>
        analyzeBillFile(
          asset.uri,
          asset.name,
          asset.mimeType ?? "application/pdf",
          selectedLanguage,
        ),
      );
    setLastAction(() => action);
    await action();
  }

  async function handleSampleBill() {
    const action = () =>
      runPipeline(() =>
        analyzeBillText(SAMPLE_ELECTRICITY_BILL_TEXT, selectedLanguage),
      );
    setLastAction(() => action);
    await action();
  }

  const isBusy = loadingStep !== null;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>SARVAM AI VOICE EXPLAINER</Text>
        <Text style={styles.title}>Understand any bill in seconds</Text>
        <Text style={styles.subtitle}>
          Snap a notice or upload a PDF. KagazSaathi explains the total, due
          date, and late fee in plain spoken language.
        </Text>
      </View>

      <Text style={styles.sectionLabel}>Preferred Voice Language</Text>
      <View style={styles.chipRow}>
        {LANGUAGE_OPTIONS.map((option) => {
          const active = option.code === selectedLanguage;
          return (
            <Pressable
              key={option.code}
              disabled={isBusy}
              onPress={() => onSelectLanguage(option.code)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.actionsCard}>
        <Pressable
          disabled={isBusy}
          onPress={handleTakePhoto}
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && styles.primaryBtnPressed,
            isBusy && styles.disabledBtn,
          ]}
        >
          <Text style={styles.primaryBtnText}>Take Photo of Bill</Text>
        </Pressable>

        <Pressable
          disabled={isBusy}
          onPress={handleUploadDocument}
          style={({ pressed }) => [
            styles.secondaryBtn,
            pressed && styles.secondaryBtnPressed,
            isBusy && styles.disabledBtn,
          ]}
        >
          <Text style={styles.secondaryBtnText}>Upload PDF / Image</Text>
        </Pressable>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>INSTANT DEMO</Text>
          <View style={styles.dividerLine} />
        </View>

        <Pressable
          disabled={isBusy}
          onPress={handleSampleBill}
          style={({ pressed }) => [
            styles.sampleBtn,
            pressed && styles.secondaryBtnPressed,
            isBusy && styles.disabledBtn,
          ]}
        >
          <Text style={styles.sampleBtnTitle}>Try Sample Electricity Bill</Text>
          <Text style={styles.sampleBtnSub}>
            UP Electricity Board · ₹4,200 due 2027-01-05 · 5% late fee
          </Text>
        </Pressable>
      </View>

      {isBusy && (
        <View style={styles.statusCard}>
          <ActivityIndicator color={COLORS.primary} size="small" />
          <View style={styles.statusTextWrap}>
            {LOADING_STEPS.map((label, idx) => {
              const active = idx === loadingStep;
              const done = idx < loadingStep;
              return (
                <Text
                  key={label}
                  style={[
                    styles.stepText,
                    active && styles.stepTextActive,
                    done && styles.stepTextDone,
                  ]}
                >
                  {done ? "✓ " : active ? "● " : "○ "}
                  {label}
                </Text>
              );
            })}
          </View>
        </View>
      )}

      {error && (
        <View style={styles.errorCard}>
          <Text style={styles.errorTitle}>Could not analyze bill</Text>
          <Text style={styles.errorBody}>{error}</Text>
          {lastAction && (
            <Pressable
              onPress={() => void lastAction()}
              style={styles.retryBtn}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  heroCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    gap: 8,
  },
  eyebrow: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  title: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: "700",
    lineHeight: 30,
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: "rgba(249, 115, 22, 0.18)",
    borderColor: COLORS.primary,
  },
  chipText: { color: COLORS.textMuted, fontSize: 13.5, fontWeight: "600" },
  chipTextActive: { color: COLORS.hindiText },
  actionsCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    gap: 12,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryBtnPressed: { backgroundColor: COLORS.primaryPressed },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  secondaryBtnPressed: { opacity: 0.8 },
  secondaryBtnText: { color: COLORS.text, fontSize: 15, fontWeight: "600" },
  disabledBtn: { opacity: 0.55 },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 2,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: COLORS.cardBorder },
  dividerText: { color: COLORS.textMuted, fontSize: 11, fontWeight: "700" },
  sampleBtn: {
    backgroundColor: "rgba(253, 230, 138, 0.08)",
    borderColor: "rgba(253, 230, 138, 0.35)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  sampleBtnTitle: { color: COLORS.hindiText, fontSize: 15, fontWeight: "700" },
  sampleBtnSub: { color: COLORS.textMuted, fontSize: 12.5 },
  statusCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.primary,
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  statusTextWrap: { flex: 1, gap: 6 },
  stepText: { color: COLORS.textMuted, fontSize: 13.5 },
  stepTextActive: { color: COLORS.text, fontWeight: "700" },
  stepTextDone: { color: COLORS.success },
  errorCard: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.danger,
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 6,
  },
  errorTitle: { color: "#fecaca", fontSize: 15, fontWeight: "700" },
  errorBody: { color: "#fee2e2", fontSize: 13.5 },
  retryBtn: {
    alignSelf: "flex-start",
    marginTop: 6,
    backgroundColor: COLORS.danger,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
});
