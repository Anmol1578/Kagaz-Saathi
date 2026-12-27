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
import { getSpeakUrl } from "../services/api";
import { playSpeechFromUrl, stopSpeech } from "../services/audio";
import {
  scheduleDueDateReminder,
  scheduleTestReminderIn5s,
} from "../services/notifications";
import { LANGUAGE_OPTIONS, type BillAnalysis } from "../types/bill";

interface BreakdownScreenProps {
  bill: BillAnalysis | null;
  onSaveReminder: (bill: BillAnalysis, notificationId: string | null) => Promise<void>;
  onGoToScan: () => void;
}

function formatRupees(value: number | null): string {
  if (value === null) return "—";
  return `₹${value.toLocaleString("en-IN")}`;
}

export function BreakdownScreen({
  bill,
  onSaveReminder,
  onGoToScan,
}: BreakdownScreenProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);

  if (!bill) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.emptyTitle}>No bill analyzed yet</Text>
        <Text style={styles.emptySub}>
          Scan a bill or tap "Try Sample Electricity Bill" on the Home tab.
        </Text>
        <Pressable onPress={onGoToScan} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Go to Scan</Text>
        </Pressable>
      </View>
    );
  }

  const langOption =
    LANGUAGE_OPTIONS.find((item) => item.code === bill.targetLanguage) ??
    LANGUAGE_OPTIONS[0];

  async function handlePlayToggle() {
    if (!bill) return;
    setAudioError(null);

    if (isPlaying) {
      await stopSpeech();
      setIsPlaying(false);
      return;
    }

    setIsLoadingAudio(true);
    try {
      const url = getSpeakUrl(
        bill.hindiSummary,
        bill.targetLanguage,
        langOption.speaker,
      );
      await playSpeechFromUrl(url, () => setIsPlaying(false));
      setIsPlaying(true);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : "Failed to stream voice audio",
      );
    } finally {
      setIsLoadingAudio(false);
    }
  }

  async function handleScheduleReminder() {
    if (!bill) return;
    try {
      const notificationId = await scheduleDueDateReminder(bill);
      await onSaveReminder(bill, notificationId);
      setReminderStatus(`Reminder scheduled for ${bill.reminderDate} & saved!`);
    } catch (err) {
      setReminderStatus(
        err instanceof Error ? err.message : "Could not schedule reminder",
      );
    }
  }

  async function handleTestReminder() {
    if (!bill) return;
    try {
      const notificationId = await scheduleTestReminderIn5s(bill);
      await onSaveReminder(bill, notificationId);
      setReminderStatus("Test notification will fire in 5 seconds!");
    } catch (err) {
      setReminderStatus(
        err instanceof Error ? err.message : "Could not schedule test alert",
      );
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Light-paper summary card */}
      <View style={styles.paperCard}>
        <View style={styles.paperHeader}>
          <Text style={styles.paperIssuer}>{bill.issuer}</Text>
          <View style={styles.paperBadge}>
            <Text style={styles.paperBadgeText}>BILL SUMMARY</Text>
          </View>
        </View>

        <View style={styles.row}>
          <Text style={styles.rowLabel}>Consumer No.</Text>
          <Text style={styles.rowValue}>{bill.consumerNo ?? "N/A"}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Previous Arrears</Text>
          <Text style={styles.rowValue}>
            {formatRupees(bill.previousArrears)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Current Charges</Text>
          <Text style={styles.rowValue}>
            {formatRupees(bill.currentCharges)}
          </Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Due Date</Text>
          <Text style={styles.rowValue}>{bill.dueDate}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Late Penalty</Text>
          <Text style={[styles.rowValue, styles.penaltyText]}>
            {bill.latePenalty}
          </Text>
        </View>

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total Payable</Text>
          <Text style={styles.totalValue}>
            {formatRupees(bill.totalPayable)}
          </Text>
        </View>
      </View>

      {/* Dark voice explanation card */}
      <View style={styles.voiceCard}>
        <View style={styles.voiceHeader}>
          <Text style={styles.voiceLabel}>
            {langOption.label} Voice Explanation
          </Text>
          <Text style={styles.modelTag}>bulbul:v4-flash</Text>
        </View>

        <View style={styles.hindiBox}>
          <Text style={styles.hindiText}>{bill.hindiSummary}</Text>
        </View>

        <Pressable
          disabled={isLoadingAudio}
          onPress={() => void handlePlayToggle()}
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && styles.primaryBtnPressed,
          ]}
        >
          {isLoadingAudio ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryBtnText}>
              {isPlaying ? "Stop Voice Playback" : "Play Voice Explanation"}
            </Text>
          )}
        </Pressable>

        {audioError && <Text style={styles.errorText}>{audioError}</Text>}

        <View style={styles.reminderActions}>
          <Pressable
            onPress={() => void handleScheduleReminder()}
            style={styles.reminderBtn}
          >
            <Text style={styles.reminderBtnText}>
              Set Payment Reminder ({bill.reminderDate})
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void handleTestReminder()}
            style={styles.testBtn}
          >
            <Text style={styles.testBtnText}>Test Reminder in 5s</Text>
          </Pressable>
        </View>

        {reminderStatus && (
          <View style={styles.successBanner}>
            <Text style={styles.successText}>{reminderStatus}</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  emptyWrap: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: "center",
    alignItems: "center",
    padding: 28,
    gap: 12,
  },
  emptyTitle: { color: COLORS.text, fontSize: 20, fontWeight: "700" },
  emptySub: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  paperCard: {
    backgroundColor: COLORS.paperBg,
    borderRadius: 16,
    padding: 18,
    gap: 4,
  },
  paperHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "#e2e8f0",
    paddingBottom: 10,
    marginBottom: 6,
  },
  paperIssuer: {
    color: COLORS.paperText,
    fontSize: 16,
    fontWeight: "700",
    flex: 1,
    paddingRight: 8,
  },
  paperBadge: {
    backgroundColor: "#fee2e2",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  paperBadgeText: {
    color: "#dc2626",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    gap: 12,
  },
  rowLabel: { color: COLORS.paperMuted, fontSize: 13.5 },
  rowValue: {
    color: COLORS.paperText,
    fontSize: 13.5,
    fontWeight: "600",
    textAlign: "right",
    flexShrink: 1,
  },
  penaltyText: { color: "#b91c1c" },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 2,
    borderTopColor: COLORS.paperBorder,
    marginTop: 8,
    paddingTop: 12,
  },
  totalLabel: { color: COLORS.paperText, fontSize: 16, fontWeight: "700" },
  totalValue: { color: COLORS.paperText, fontSize: 22, fontWeight: "800" },
  voiceCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    gap: 14,
  },
  voiceHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  voiceLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.7,
  },
  modelTag: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: "700",
  },
  hindiBox: {
    backgroundColor: COLORS.bg,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.primary,
    borderRadius: 10,
    padding: 14,
  },
  hindiText: {
    color: COLORS.hindiText,
    fontSize: 16,
    lineHeight: 24,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 15,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  primaryBtnPressed: { backgroundColor: COLORS.primaryPressed },
  primaryBtnText: { color: "#fff", fontSize: 15.5, fontWeight: "700" },
  reminderActions: { gap: 10 },
  reminderBtn: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  reminderBtnText: { color: "#86efac", fontSize: 14, fontWeight: "700" },
  testBtn: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  testBtnText: { color: COLORS.textMuted, fontSize: 13.5, fontWeight: "600" },
  successBanner: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  successText: { color: "#bbf7d0", fontSize: 13.5, fontWeight: "600" },
  errorText: { color: "#fca5a5", fontSize: 13 },
});
