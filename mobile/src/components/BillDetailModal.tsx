import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { COLORS, FONTS } from "../constants/theme";
import { AudioWaveform } from "./AudioWaveform";
import { getSpeakUrl } from "../services/api";
import { playSpeechFromUrl, stopSpeech } from "../services/audio";
import {
  scheduleDueDateReminder,
  scheduleTestReminderIn5s,
} from "../services/notifications";
import {
  LANGUAGE_OPTIONS,
  type Bill,
  type SupportedLanguage,
} from "../types/bill";

interface BillDetailModalProps {
  bill: Bill | null;
  selectedLanguage: SupportedLanguage;
  startInEditMode?: boolean;
  onClose: () => void;
  onDeleteBill: (id: string) => Promise<void | unknown>;
  onTogglePaid: (id: string) => Promise<void>;
  onUpdateBill: (updated: Bill) => Promise<void>;
}

function formatRupees(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `₹${value.toLocaleString("en-IN")}`;
}

export function BillDetailModal({
  bill,
  selectedLanguage,
  startInEditMode = false,
  onClose,
  onDeleteBill,
  onTogglePaid,
  onUpdateBill,
}: BillDetailModalProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [editMerchant, setEditMerchant] = useState("");
  const [editItem, setEditItem] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editPenalty, setEditPenalty] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    setAudioError(null);
    setReminderStatus(null);
    setIsPlaying(false);
    setIsLoadingAudio(false);
    setIsEditing(Boolean(bill && startInEditMode));
    setEditError(null);
    if (bill) {
      setEditMerchant(bill.merchant);
      setEditItem(bill.item);
      setEditAmount(String(bill.amount));
      setEditDueDate(bill.dueDate ?? "");
      setEditPenalty(bill.latePenalty ?? "");
    }
  }, [bill?.id, startInEditMode]);

  if (!bill) return null;

  const activeLang = bill.targetLanguage || selectedLanguage;
  const langOption =
    LANGUAGE_OPTIONS.find((item) => item.code === activeLang) ??
    LANGUAGE_OPTIONS[0];

  async function handleClose() {
    await stopSpeech();
    setIsPlaying(false);
    setIsEditing(false);
    onClose();
  }

  async function handleSaveEdits() {
    if (!bill) return;
    const parsedAmt = Number(editAmount.replace(/[^\d.]/g, ""));
    if (!editMerchant.trim() || !editItem.trim()) {
      setEditError("Merchant and item name cannot be empty.");
      return;
    }
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setEditError("Please enter a valid positive amount.");
      return;
    }

    const cleanDue = editDueDate.trim() || null;
    const cleanPenalty = editPenalty.trim() || null;
    const updated: Bill = {
      ...bill,
      merchant: editMerchant.trim(),
      item: editItem.trim(),
      amount: parsedAmt,
      dueDate: cleanDue,
      latePenalty: cleanPenalty,
    };
    await onUpdateBill(updated);
    setEditError(null);
    setIsEditing(false);
  }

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
      const url = getSpeakUrl(bill.hindiLine, activeLang, langOption.speaker);
      await playSpeechFromUrl(url, () => setIsPlaying(false));
      setIsPlaying(true);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : "Could not play audio.",
      );
    } finally {
      setIsLoadingAudio(false);
    }
  }

  async function handleScheduleDueReminder() {
    if (!bill) return;
    try {
      const { notificationId, message } = await scheduleDueDateReminder(bill);
      await onUpdateBill({
        ...bill,
        notificationId,
        reminderAt: `${bill.dueDate}T09:00:00`,
      });
      setReminderStatus(message);
    } catch (err) {
      setReminderStatus(
        err instanceof Error ? err.message : "Could not schedule reminder.",
      );
    }
  }

  async function handleTestReminder() {
    if (!bill) return;
    try {
      const { notificationId, message } = await scheduleTestReminderIn5s(bill);
      await onUpdateBill({ ...bill, notificationId });
      setReminderStatus(message);
    } catch (err) {
      setReminderStatus(
        err instanceof Error ? err.message : "Could not schedule test alert.",
      );
    }
  }

  async function handleDelete() {
    if (!bill) return;
    await stopSpeech();
    setIsPlaying(false);
    await onDeleteBill(bill.id);
    onClose();
  }

  return (
    <Modal
      visible={bill !== null}
      animationType="slide"
      transparent
      onRequestClose={() => void handleClose()}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={styles.headerTitleWrap}>
              <Text style={styles.eyebrow}>
                {bill.customCategory || bill.category}
                {bill.billType ? ` · ${bill.billType}` : ""}
              </Text>
              <Text style={styles.sheetTitle} numberOfLines={1}>
                {bill.item}
              </Text>
            </View>

            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  setEditError(null);
                  setIsEditing((prev) => !prev);
                }}
                accessibilityLabel={isEditing ? "Cancel editing" : "Edit bill"}
                style={styles.editHeaderBtn}
                hitSlop={8}
              >
                <Ionicons
                  name={isEditing ? "close-circle-outline" : "create-outline"}
                  size={16}
                  color={COLORS.accent}
                />
                <Text style={styles.editHeaderText}>
                  {isEditing ? "Cancel" : "Edit"}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleClose()}
                accessibilityLabel="Close bill details"
                style={styles.closeBtn}
                hitSlop={10}
              >
                <Ionicons name="close" size={20} color={COLORS.ink} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {isEditing ? (
              <View style={styles.card}>
                <Text style={styles.eyebrow}>Edit extracted fields</Text>

                <View style={styles.editField}>
                  <Text style={styles.editLabel}>Merchant</Text>
                  <TextInput
                    value={editMerchant}
                    onChangeText={setEditMerchant}
                    style={styles.editInput}
                  />
                </View>

                <View style={styles.editField}>
                  <Text style={styles.editLabel}>Item / Product</Text>
                  <TextInput
                    value={editItem}
                    onChangeText={setEditItem}
                    style={styles.editInput}
                  />
                </View>

                <View style={styles.editRow}>
                  <View style={[styles.editField, styles.half]}>
                    <Text style={styles.editLabel}>Amount (₹)</Text>
                    <TextInput
                      value={editAmount}
                      onChangeText={setEditAmount}
                      keyboardType="numeric"
                      style={styles.editInput}
                    />
                  </View>

                  <View style={[styles.editField, styles.half]}>
                    <Text style={styles.editLabel}>Due Date (YYYY-MM-DD)</Text>
                    <TextInput
                      value={editDueDate}
                      onChangeText={setEditDueDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={COLORS.muted}
                      style={styles.editInput}
                    />
                  </View>
                </View>

                <View style={styles.editField}>
                  <Text style={styles.editLabel}>Late Penalty</Text>
                  <TextInput
                    value={editPenalty}
                    onChangeText={setEditPenalty}
                    placeholder="e.g. 5% late surcharge"
                    placeholderTextColor={COLORS.muted}
                    style={styles.editInput}
                  />
                </View>

                {editError && <Text style={styles.errorText}>{editError}</Text>}

                <Pressable
                  onPress={() => void handleSaveEdits()}
                  style={styles.playBtn}
                >
                  <Ionicons name="checkmark" size={16} color={COLORS.accentInk} />
                  <Text style={styles.playBtnText}>Save changes</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.card}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Merchant</Text>
                  <Text style={styles.detailValue}>{bill.merchant}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Category</Text>
                  <Text style={styles.detailValue}>
                    {bill.customCategory || bill.category}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Previous Arrears</Text>
                  <Text style={styles.detailValue}>
                    {formatRupees(bill.previousArrears)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Current Charges</Text>
                  <Text style={styles.detailValue}>
                    {formatRupees(bill.currentCharges)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Due Date</Text>
                  <Text style={styles.detailValue}>
                    {bill.dueDate ?? "No due date"}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Late Penalty</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      bill.latePenalty ? styles.penaltyText : undefined,
                    ]}
                  >
                    {bill.latePenalty ?? "None"}
                  </Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total Payable</Text>
                  <Text style={styles.totalValue}>
                    {formatRupees(bill.amount)}
                  </Text>
                </View>
              </View>
            )}

            {/* Voice summary card */}
            <View style={styles.card}>
              <View style={styles.summaryHeader}>
                <Text style={styles.eyebrow}>
                  {langOption.label} explanation
                </Text>
                <Text style={styles.modelTag}>bulbul:v4-flash</Text>
              </View>

              <View style={styles.compareGrid}>
                <View style={styles.compareCol}>
                  <Text style={styles.compareLabel}>BEFORE · ENGLISH NOTICE</Text>
                  <Text style={styles.compareTextBefore} numberOfLines={4}>
                    {bill.extractedText ||
                      `${bill.merchant} — ${bill.item} (${formatRupees(bill.amount)})${bill.dueDate ? `, due ${bill.dueDate}` : ""}${bill.latePenalty ? `. ${bill.latePenalty}` : "."}`}
                  </Text>
                </View>
                <View style={[styles.compareCol, styles.compareColAfter]}>
                  <Text style={styles.compareLabelAfter}>
                    AFTER · {langOption.label.toUpperCase()}
                  </Text>
                  <Text style={styles.quoteText}>{bill.hindiLine}</Text>
                </View>
              </View>

              <Pressable
                disabled={isLoadingAudio}
                onPress={() => void handlePlayToggle()}
                accessibilityLabel={
                  isPlaying ? "Stop playback" : "Play this bill"
                }
                style={({ pressed }) => [
                  styles.playBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                {isLoadingAudio ? (
                  <ActivityIndicator color={COLORS.accentInk} size="small" />
                ) : (
                  <>
                    {isPlaying ? (
                      <AudioWaveform color={COLORS.accentInk} size={14} />
                    ) : (
                      <Ionicons
                        name="play"
                        size={16}
                        color={COLORS.accentInk}
                      />
                    )}
                    <Text style={styles.playBtnText}>
                      {isPlaying ? "Stop playback" : "Play this bill"}
                    </Text>
                  </>
                )}
              </Pressable>

              {audioError && <Text style={styles.errorText}>{audioError}</Text>}
            </View>

            {/* Actions */}
            <View style={styles.card}>
              <Text style={styles.eyebrow}>Reminders & status</Text>

              {bill.dueDate ? (
                <View style={styles.reminderRow}>
                  <Pressable
                    onPress={() => void handleScheduleDueReminder()}
                    style={({ pressed }) => [
                      styles.reminderBtn,
                      pressed && styles.pressedOpacity,
                    ]}
                  >
                    <Ionicons
                      name="notifications-outline"
                      size={16}
                      color={COLORS.sage}
                    />
                    <Text style={styles.reminderBtnText}>
                      Remind 2 days before ({bill.dueDate})
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleTestReminder()}
                    style={styles.ghostLinkBtn}
                  >
                    <Text style={styles.ghostLinkText}>Test in 5s</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.reminderRow}>
                  <Text style={styles.noDueText}>
                    No due date on this receipt.
                  </Text>
                  <Pressable
                    onPress={() => void handleTestReminder()}
                    style={styles.ghostLinkBtn}
                  >
                    <Text style={styles.ghostLinkText}>Test in 5s</Text>
                  </Pressable>
                </View>
              )}

              {reminderStatus && (
                <View style={styles.statusBanner}>
                  <Text style={styles.statusBannerText}>{reminderStatus}</Text>
                </View>
              )}

              <Pressable
                onPress={() => void onTogglePaid(bill.id)}
                style={({ pressed }) => [
                  styles.paidToggleBtn,
                  bill.paid && styles.paidToggleBtnActive,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Ionicons
                  name={
                    bill.paid
                      ? "checkmark-circle"
                      : "checkmark-circle-outline"
                  }
                  size={18}
                  color={bill.paid ? COLORS.sage : COLORS.ink}
                />
                <Text
                  style={[
                    styles.paidToggleText,
                    bill.paid && styles.paidToggleTextActive,
                  ]}
                >
                  {bill.paid ? "Marked as paid" : "Mark as paid"}
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => void handleDelete()}
              accessibilityLabel="Remove bill"
              style={styles.removeTextBtn}
            >
              <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
              <Text style={styles.removeText}>Remove bill</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(32, 23, 30, 0.48)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: COLORS.line,
    width: "100%",
    maxWidth: 540,
    maxHeight: "92%",
    paddingTop: 18,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 22,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  headerTitleWrap: { flex: 1, gap: 2, paddingRight: 12 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  editHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
    minHeight: 36,
  },
  editHeaderText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  eyebrow: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  sheetTitle: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "700",
    fontFamily: FONTS.display,
  },
  closeBtn: {
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    padding: 9,
    minWidth: 40,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: { padding: 20, gap: 14, paddingBottom: 34 },
  card: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    gap: 10,
  },
  editField: { gap: 4 },
  editRow: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  editLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  editInput: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.ink,
    fontSize: 13.5,
    fontFamily: FONTS.body,
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    gap: 12,
  },
  detailLabel: {
    color: COLORS.muted,
    fontSize: 13.5,
    fontFamily: FONTS.body,
  },
  detailValue: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
    textAlign: "right",
    flexShrink: 1,
  },
  penaltyText: { color: COLORS.accent },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 6,
  },
  totalLabel: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  totalValue: {
    color: COLORS.ink,
    fontSize: 24,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  summaryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  modelTag: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.mono,
  },
  quoteStrip: {
    backgroundColor: COLORS.recessed,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 14,
  },
  quoteText: {
    color: COLORS.ink,
    fontSize: 14.5,
    lineHeight: 22,
    fontFamily: FONTS.body,
  },
  playBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  pressedOpacity: { opacity: 0.85 },
  playBtnText: {
    color: COLORS.accentInk,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  errorText: { color: COLORS.danger, fontSize: 12.5, fontFamily: FONTS.body },
  reminderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
  },
  reminderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.sageBg,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  reminderBtnText: {
    color: COLORS.sage,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  noDueText: { color: COLORS.muted, fontSize: 13, fontFamily: FONTS.body },
  ghostLinkBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  ghostLinkText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
    textDecorationLine: "underline",
  },
  statusBanner: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 10,
    padding: 11,
  },
  statusBannerText: {
    color: COLORS.sage,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  paidToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingVertical: 12,
  },
  paidToggleBtnActive: { backgroundColor: COLORS.sageBg },
  paidToggleText: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  paidToggleTextActive: { color: COLORS.sage },
  removeTextBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
  },
  removeText: {
    color: COLORS.danger,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  compareGrid: {
    gap: 10,
  },
  compareCol: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  compareColAfter: {
    backgroundColor: COLORS.surface,
    borderColor: "rgba(109, 40, 73, 0.22)",
  },
  compareLabel: {
    color: COLORS.muted,
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontFamily: FONTS.body,
  },
  compareLabelAfter: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontFamily: FONTS.body,
  },
  compareTextBefore: {
    color: COLORS.muted,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONTS.mono,
  },
});
