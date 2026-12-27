import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { COLORS } from "../constants/theme";
import { getSpeakUrl } from "../services/api";
import { playSpeechFromUrl, stopSpeech } from "../services/audio";
import { estimateLateFeeAvoided } from "../services/storage";
import { LANGUAGE_OPTIONS, type SavedBill } from "../types/bill";

interface RemindersScreenProps {
  bills: SavedBill[];
  onTogglePaid: (id: string) => Promise<void>;
}

function getDaysRemaining(dueDate: string): string {
  const due = new Date(`${dueDate}T00:00:00`);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((due.getTime() - now.getTime()) / 86_400_000);
  if (Number.isNaN(diffDays)) return "Upcoming";
  if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`;
  if (diffDays === 0) return "Due today";
  return `${diffDays}d left`;
}

export function RemindersScreen({ bills, onTogglePaid }: RemindersScreenProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);

  const totalFeesAvoided = bills.reduce(
    (sum, bill) => sum + estimateLateFeeAvoided(bill),
    0,
  );

  async function handlePlay(bill: SavedBill) {
    if (playingId === bill.id) {
      await stopSpeech();
      setPlayingId(null);
      return;
    }

    const langOption =
      LANGUAGE_OPTIONS.find((item) => item.code === bill.targetLanguage) ??
      LANGUAGE_OPTIONS[0];
    const url = getSpeakUrl(
      bill.hindiSummary,
      bill.targetLanguage,
      langOption.speaker,
    );
    setPlayingId(bill.id);
    try {
      await playSpeechFromUrl(url, () => setPlayingId(null));
    } catch {
      setPlayingId(null);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.savingsBanner}>
        <Text style={styles.savingsLabel}>SAVE MORE MONEY TRACKER</Text>
        <Text style={styles.savingsAmount}>
          ₹{totalFeesAvoided.toLocaleString("en-IN")} in late fees avoided
        </Text>
        <Text style={styles.savingsSub}>
          {bills.filter((b) => !b.paid).length} active reminder(s) ·{" "}
          {bills.filter((b) => b.paid).length} paid on time
        </Text>
      </View>

      {bills.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No saved reminders yet</Text>
          <Text style={styles.emptySub}>
            Analyze a bill and tap "Set Payment Reminder" to track due dates and
            avoid late penalties.
          </Text>
        </View>
      ) : (
        bills.map((bill) => {
          const playing = playingId === bill.id;
          return (
            <View
              key={bill.id}
              style={[styles.billCard, bill.paid && styles.billCardPaid]}
            >
              <View style={styles.billTop}>
                <View style={styles.billInfo}>
                  <Text style={styles.billIssuer}>{bill.issuer}</Text>
                  <Text style={styles.billMeta}>
                    Due {bill.dueDate} · {getDaysRemaining(bill.dueDate)}
                  </Text>
                </View>
                <Text style={styles.billAmount}>
                  ₹{bill.totalPayable.toLocaleString("en-IN")}
                </Text>
              </View>

              <View style={styles.billActions}>
                <Pressable
                  onPress={() => void handlePlay(bill)}
                  style={styles.playBtn}
                >
                  <Text style={styles.playBtnText}>
                    {playing ? "Stop Voice" : "Play Voice"}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void onTogglePaid(bill.id)}
                  style={[
                    styles.paidBtn,
                    bill.paid && styles.paidBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.paidBtnText,
                      bill.paid && styles.paidBtnTextActive,
                    ]}
                  >
                    {bill.paid ? "Paid ✓" : "Mark Paid"}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 20, gap: 14, paddingBottom: 32 },
  savingsBanner: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    gap: 4,
  },
  savingsLabel: {
    color: "#86efac",
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  savingsAmount: { color: "#dcfce7", fontSize: 22, fontWeight: "800" },
  savingsSub: { color: "#bbf7d0", fontSize: 13 },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 16,
    padding: 22,
    gap: 6,
  },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: "700" },
  emptySub: { color: COLORS.textMuted, fontSize: 13.5, lineHeight: 20 },
  billCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  billCardPaid: { opacity: 0.65 },
  billTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  billInfo: { flex: 1, gap: 4 },
  billIssuer: { color: COLORS.text, fontSize: 16, fontWeight: "700" },
  billMeta: { color: COLORS.hindiText, fontSize: 13 },
  billAmount: { color: COLORS.text, fontSize: 18, fontWeight: "800" },
  billActions: { flexDirection: "row", gap: 10 },
  playBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  playBtnText: { color: "#fff", fontSize: 13.5, fontWeight: "700" },
  paidBtn: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderColor: COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  paidBtnActive: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
  },
  paidBtnText: { color: COLORS.textMuted, fontSize: 13.5, fontWeight: "700" },
  paidBtnTextActive: { color: "#86efac" },
});
