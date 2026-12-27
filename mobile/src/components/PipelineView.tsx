import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";
import { fetchBackendHealth } from "../services/api";
import type { Bill, SupportedLanguage } from "../types/bill";

interface PipelineViewProps {
  latestBill: Bill | null;
  selectedLanguage?: SupportedLanguage;
}

const STAGES = [
  {
    step: "01",
    model: "Sarvam Vision / Doc AI",
    endpoint: "POST /doc-ai/v1/job/parse",
    title: "Document & Image OCR",
    desc: "Extracts raw English text and tables from bill photos, screenshots, or PDFs.",
    icon: "scan-outline" as const,
  },
  {
    step: "02",
    model: "Sarvam 105B",
    endpoint: "POST /v2/chat/completions",
    title: "Strict JSON & Hinglish",
    desc: "Parses merchant, item, category, due date, and late fee into Zod-validated JSON.",
    icon: "code-slash-outline" as const,
  },
  {
    step: "03",
    model: "Mayura:v1",
    endpoint: "POST /translate",
    title: "Regional Translation",
    desc: "Localizes explanations into Tamil, Telugu, Bengali, or Marathi with fallback.",
    icon: "language-outline" as const,
  },
  {
    step: "04",
    model: "Bulbul:v4-flash",
    endpoint: "POST /text-to-speech/stream",
    title: "Streaming MP3 + Cache",
    desc: "Streams natural regional voice with a bounded 75-clip LRU memory cache.",
    icon: "volume-high-outline" as const,
  },
];

export function PipelineView({
  latestBill: _latestBill,
  selectedLanguage: _selectedLanguage,
}: PipelineViewProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= 768;

  const [health, setHealth] = useState<{
    status: string;
    cachedClips: number;
  } | null>(null);
  const [checking, setChecking] = useState(false);

  async function checkHealth() {
    setChecking(true);
    try {
      const res = await fetchBackendHealth();
      setHealth(res);
    } catch {
      setHealth(null);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    void checkHealth();
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerBlock}>
          <Text style={styles.title}>Sarvam AI Pipeline</Text>
          <Text style={styles.subtitle}>
            Four models working together to read, structure, translate, and speak your bills.
          </Text>
        </View>
        <Pressable
          disabled={checking}
          onPress={() => void checkHealth()}
          style={styles.refreshBtn}
        >
          {checking ? (
            <ActivityIndicator size="small" color={COLORS.accent} />
          ) : (
            <>
              <Ionicons name="refresh" size={14} color={COLORS.accent} />
              <Text style={styles.refreshText}>Refresh</Text>
            </>
          )}
        </Pressable>
      </View>

      {/* Top 3 Telemetry Cards */}
      <View style={[styles.telemetryGrid, isWide && styles.telemetryGridWide]}>
        <View style={styles.telemetryTile}>
          <Text style={styles.tileLabel}>Sarvam Models</Text>
          <Text style={styles.tileValue}>4</Text>
          <Text style={styles.tileMeta}>Vision · 105B · Mayura · Bulbul</Text>
        </View>

        <View style={styles.telemetryTile}>
          <Text style={styles.tileLabel}>Cached TTS Clips</Text>
          <Text style={styles.tileValue}>
            {health ? health.cachedClips : "—"}
          </Text>
          <Text style={styles.tileMeta}>Bounded LRU (max 75)</Text>
        </View>

        <View style={styles.telemetryTile}>
          <Text style={styles.tileLabel}>Languages</Text>
          <Text style={styles.tileValue}>5</Text>
          <Text style={styles.tileMeta}>HI · TA · TE · BN · MR</Text>
        </View>
      </View>

      {/* 2x2 Sarvam Pipeline Stages */}
      <View style={[styles.stagesGrid, isWide && styles.stagesGridWide]}>
        {STAGES.map((stage) => (
          <View
            key={stage.step}
            style={[styles.stageCard, isWide && styles.stageCardWide]}
          >
            <View style={styles.stageTop}>
              <View style={styles.stageIconBox}>
                <Ionicons name={stage.icon} size={16} color={COLORS.accent} />
              </View>
              <Text style={styles.modelPillText}>{stage.model}</Text>
            </View>
            <Text style={styles.stageTitle}>
              {stage.step}. {stage.title}
            </Text>
            <Text style={styles.stageDesc}>{stage.desc}</Text>
            <Text style={styles.endpointText}>{stage.endpoint}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
  },
  headerBlock: { gap: 2 },
  title: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.4,
  },
  subtitle: {
    color: COLORS.muted,
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: FONTS.body,
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  refreshText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  telemetryGrid: { gap: 10 },
  telemetryGridWide: { flexDirection: "row", gap: 12 },
  telemetryTile: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 3,
    ...SOFT_SHADOW,
  },
  tileLabel: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  tileValue: {
    color: COLORS.ink,
    fontSize: 19,
    fontWeight: "800",
    fontFamily: FONTS.display,
  },
  tileMeta: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },

  stagesGrid: { gap: 10 },
  stagesGridWide: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  stageCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 4,
    ...SOFT_SHADOW,
  },
  stageCardWide: { width: "49%" },
  stageTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stageIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  modelPillText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: FONTS.mono,
  },
  stageTitle: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  stageDesc: {
    color: COLORS.muted,
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: FONTS.body,
  },
  endpointText: {
    color: COLORS.sage,
    fontSize: 11,
    fontFamily: FONTS.mono,
  },
});
