import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";
import {
  scheduleCustomDateTimeReminder,
  scheduleTestReminderIn5s,
} from "../services/notifications";
import { estimateAvoidedFee } from "../services/storage";
import type { Bill, SupportedLanguage } from "../types/bill";

interface RemindersViewProps {
  bills: Bill[];
  selectedLanguage: SupportedLanguage;
  onAddBill: (bill: Bill) => Promise<void>;
  onTogglePaid: (id: string) => Promise<void>;
  onUpdateBill: (updated: Bill) => Promise<void>;
  onSelectBill: (bill: Bill) => void;
}

function getDefaultDateIso(daysAhead = 2): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

function getDaysUntil(dueDate: string): number {
  const due = new Date(`${dueDate}T00:00:00`);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  if (Number.isNaN(due.getTime())) return 999;
  return Math.ceil((due.getTime() - now.getTime()) / 86_400_000);
}

function getDaysLabel(dueDate: string): string {
  const diff = getDaysUntil(dueDate);
  if (diff === 999) return dueDate;
  if (diff < 0) return `${Math.abs(diff)}d overdue`;
  if (diff === 0) return "Due today";
  return `${diff}d left`;
}

export function RemindersView({
  bills,
  selectedLanguage,
  onAddBill,
  onTogglePaid,
  onUpdateBill,
  onSelectBill,
}: RemindersViewProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const [newTitle, setNewTitle] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [customDate, setCustomDate] = useState<string>(getDefaultDateIso(2));
  const [customTime, setCustomTime] = useState<string>("09:00");
  const [feedback, setFeedback] = useState<string | null>(null);

  // Per-bill inline calendar & time picker state
  const [pickingBillId, setPickingBillId] = useState<string | null>(null);
  const [billDateDraft, setBillDateDraft] = useState<string>(
    getDefaultDateIso(2),
  );
  const [billTimeDraft, setBillTimeDraft] = useState<string>("09:00");

  const unpaidLedgerBills = useMemo(
    () => bills.filter((b) => !b.paid),
    [bills],
  );

  const activeRemindersCount = useMemo(
    () => bills.filter((b) => !b.paid && Boolean(b.notificationId)).length,
    [bills],
  );

  const dueThisWeek = useMemo(
    () =>
      bills
        .filter(
          (b) =>
            !b.paid &&
            Boolean(b.dueDate) &&
            getDaysUntil(b.dueDate as string) <= 7,
        )
        .sort(
          (a, b) =>
            getDaysUntil(a.dueDate as string) -
            getDaysUntil(b.dueDate as string),
        ),
    [bills],
  );

  const dueLater = useMemo(
    () =>
      bills
        .filter(
          (b) =>
            !b.paid &&
            (!b.dueDate || getDaysUntil(b.dueDate as string) > 7),
        )
        .sort((a, b) => {
          if (a.dueDate && b.dueDate) {
            return (
              new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
            );
          }
          if (a.dueDate) return -1;
          if (b.dueDate) return 1;
          return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
        }),
    [bills],
  );

  const totalFeesAvoided = useMemo(
    () =>
      bills.reduce((sum, b) => {
        if (b.paid || b.notificationId) return sum + estimateAvoidedFee(b);
        return sum;
      }, 0),
    [bills],
  );

  function openBillDatePicker(bill: Bill) {
    if (pickingBillId === bill.id) {
      setPickingBillId(null);
      return;
    }
    setBillDateDraft(bill.dueDate ?? getDefaultDateIso(2));
    setBillTimeDraft("09:00");
    setPickingBillId(bill.id);
  }

  async function handleSaveBillReminder(bill: Bill) {
    const target = new Date(`${billDateDraft}T${billTimeDraft}:00`);
    try {
      const res = await scheduleCustomDateTimeReminder(bill, target);
      await onUpdateBill({
        ...bill,
        notificationId: res.notificationId,
        reminderAt: res.reminderAt,
      });
      setPickingBillId(null);
      setFeedback(`Reminder set for "${bill.item}" — ${res.message}`);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : "Please select a valid date and time.",
      );
    }
  }

  async function handleCreateCustomReminder() {
    const title = newTitle.trim();
    const amount = Number(newAmount.replace(/[^\d.]/g, ""));
    if (!title) {
      setFeedback("Enter a reminder title first.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback("Enter a valid rupee amount.");
      return;
    }

    const target = new Date(`${customDate}T${customTime}:00`);
    const bill: Bill = {
      id: `rem-${Date.now()}`,
      merchant: "Scheduled Reminder",
      item: title,
      category: "Other",
      billType: "Reminder",
      amount,
      previousArrears: null,
      currentCharges: amount,
      dueDate: customDate,
      latePenalty: null,
      hindiLine: `${title} ka payment reminder ${amount.toLocaleString("en-IN")} rupaye hai, tarikh ${customDate}.`,
      targetLanguage: selectedLanguage,
      pipelineMode: "fallback",
      addedAt: new Date().toISOString(),
    };

    try {
      const res = await scheduleCustomDateTimeReminder(bill, target);
      await onAddBill({
        ...bill,
        notificationId: res.notificationId,
        reminderAt: res.reminderAt,
      });
      setNewTitle("");
      setNewAmount("");
      setFeedback(res.message);
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : "Please enter a valid date and time.",
      );
    }
  }

  async function handleTest5s(bill: Bill) {
    try {
      const res = await scheduleTestReminderIn5s(bill);
      await onUpdateBill({ ...bill, notificationId: res.notificationId });
      setFeedback(res.message);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "Could not schedule test alert.",
      );
    }
  }

  function renderScheduleRow(bill: Bill) {
    return (
      <Pressable
        key={bill.id}
        onPress={() => onSelectBill(bill)}
        style={styles.scheduleRow}
      >
        <View style={styles.cardInfo}>
          <Text style={styles.cardItem}>{bill.item}</Text>
          <Text style={styles.cardMerchant}>
            {bill.merchant}
            {bill.dueDate
              ? ` · Due ${bill.dueDate} (${getDaysLabel(bill.dueDate)})`
              : " · Flexible due date"}
          </Text>
        </View>

        <Text style={styles.cardAmount}>
          ₹{bill.amount.toLocaleString("en-IN")}
        </Text>

        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => void handleTest5s(bill)}
            style={styles.testBtn}
          >
            <Text style={styles.testBtnText}>Test in 5s</Text>
          </Pressable>
          <Pressable
            onPress={() => void onTogglePaid(bill.id)}
            style={styles.paidBtn}
          >
            <Text style={styles.paidBtnText}>Mark paid</Text>
          </Pressable>
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.eyebrow}>Save More Money · Payment Alerts</Text>
          <Text style={styles.title}>Smart Payment Reminders</Text>
        </View>
      </View>

      {/* Top 3 Compact Summary Cards */}
      <View style={[styles.kpiGrid, isDesktop && styles.kpiGridDesktop]}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Active Reminders</Text>
          <Text style={styles.kpiValue}>{activeRemindersCount}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Due Within 7 Days</Text>
          <Text style={styles.kpiValue}>{dueThisWeek.length}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Potential Fees Avoided</Text>
          <Text style={[styles.kpiValue, styles.kpiSage]}>
            ₹{totalFeesAvoided.toLocaleString("en-IN")}
          </Text>
        </View>
      </View>

      {/* Real Ledger Bills Activation Row (no dummy templates) */}
      {unpaidLedgerBills.length === 0 ? (
        <View style={styles.emptyLedgerRemCard}>
          <Ionicons name="notifications-off-outline" size={22} color={COLORS.muted} />
          <Text style={styles.emptyLedgerRemText}>
            No unpaid bills in your ledger yet — add a bill above or create a custom reminder below.
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.templatesGrid,
            isDesktop && styles.templatesGridDesktop,
          ]}
        >
          {unpaidLedgerBills.map((bill) => {
            const isActive = Boolean(bill.notificationId);
            const isPicking = pickingBillId === bill.id;
            const statusLabel =
              isActive && bill.reminderAt
                ? `Active · ${new Date(bill.reminderAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
                : "No reminder set";
            return (
              <View
                key={`act-${bill.id}`}
                style={[
                  styles.templateCard,
                  isDesktop && styles.templateCardDesktop,
                ]}
              >
                <View style={styles.tplTop}>
                  <Text style={styles.tplCategory}>
                    {bill.customCategory || bill.category}
                  </Text>
                  <Text style={styles.tplAmount}>
                    ₹{bill.amount.toLocaleString("en-IN")}
                  </Text>
                </View>
                <Text style={styles.tplTitle} numberOfLines={1}>
                  {bill.item}
                </Text>
                <Text style={styles.tplSub} numberOfLines={1}>
                  {bill.merchant}
                  {bill.latePenalty
                    ? ` · ${bill.latePenalty}`
                    : bill.dueDate
                      ? ` · Due ${bill.dueDate}`
                      : " · Flexible due date"}
                </Text>
                <View style={styles.tplFooter}>
                  <Text
                    style={[
                      styles.tplSuggest,
                      !isActive && styles.tplUnsetLabel,
                    ]}
                    numberOfLines={1}
                  >
                    {statusLabel}
                  </Text>
                  <Pressable
                    onPress={() => openBillDatePicker(bill)}
                    style={[
                      styles.tplActivateBtn,
                      isActive && !isPicking && styles.tplActiveBtn,
                    ]}
                  >
                    <Ionicons
                      name={
                        isPicking
                          ? "close"
                          : isActive
                            ? "checkmark"
                            : "calendar-outline"
                      }
                      size={13}
                      color={
                        isActive && !isPicking ? COLORS.sage : COLORS.accentInk
                      }
                    />
                    <Text
                      style={[
                        styles.tplActivateText,
                        isActive && !isPicking && styles.tplActiveText,
                      ]}
                    >
                      {isPicking ? "Cancel" : isActive ? "Change" : "Set reminder"}
                    </Text>
                  </Pressable>
                </View>

                {isPicking && (
                  <View style={styles.inlineBillPicker}>
                    <View style={styles.inlinePickerInputs}>
                      {Platform.OS === "web" ? (
                        <input
                          type="date"
                          value={billDateDraft}
                          onChange={(e) => setBillDateDraft(e.target.value)}
                          style={{
                            backgroundColor: COLORS.card,
                            border: `1px solid ${COLORS.line}`,
                            borderRadius: 8,
                            padding: "6px 8px",
                            fontSize: 12.5,
                            color: COLORS.ink,
                            fontFamily: "inherit",
                            flex: 1,
                            minWidth: 0,
                          }}
                        />
                      ) : (
                        <TextInput
                          value={billDateDraft}
                          onChangeText={setBillDateDraft}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={COLORS.muted}
                          style={[styles.pickerInput, styles.inlineMiniInput]}
                        />
                      )}

                      {Platform.OS === "web" ? (
                        <input
                          type="time"
                          value={billTimeDraft}
                          onChange={(e) => setBillTimeDraft(e.target.value)}
                          style={{
                            backgroundColor: COLORS.card,
                            border: `1px solid ${COLORS.line}`,
                            borderRadius: 8,
                            padding: "6px 8px",
                            fontSize: 12.5,
                            color: COLORS.ink,
                            fontFamily: "inherit",
                            width: 100,
                          }}
                        />
                      ) : (
                        <TextInput
                          value={billTimeDraft}
                          onChangeText={setBillTimeDraft}
                          placeholder="09:00"
                          placeholderTextColor={COLORS.muted}
                          style={[styles.pickerInput, styles.inlineMiniTime]}
                        />
                      )}
                    </View>

                    <Pressable
                      onPress={() => void handleSaveBillReminder(bill)}
                      style={styles.inlineSaveBtn}
                    >
                      <Text style={styles.inlineSaveText}>Save Alert</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {/* Always-Visible Inline Custom Reminder Form */}
      <View style={styles.schedulerCard}>
        <Text style={styles.cardLabel}>Add custom reminder</Text>
        <View
          style={[
            styles.customPickerRow,
            isDesktop && styles.inlineFormDesktop,
          ]}
        >
          <View style={[styles.pickerField, styles.titleField]}>
            <Text style={styles.pickerLabel}>Title</Text>
            <TextInput
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder="e.g. Society Maintenance"
              placeholderTextColor={COLORS.muted}
              style={styles.pickerInput}
            />
          </View>

          <View style={[styles.pickerField, styles.amtField]}>
            <Text style={styles.pickerLabel}>Amount (₹)</Text>
            <TextInput
              value={newAmount}
              onChangeText={setNewAmount}
              keyboardType="numeric"
              placeholder="2500"
              placeholderTextColor={COLORS.muted}
              style={styles.pickerInput}
            />
          </View>

          <View style={styles.pickerField}>
            <Text style={styles.pickerLabel}>Date</Text>
            {Platform.OS === "web" ? (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                style={{
                  backgroundColor: COLORS.recessed,
                  border: `1px solid ${COLORS.line}`,
                  borderRadius: 10,
                  padding: "8px 10px",
                  fontSize: 13,
                  color: COLORS.ink,
                  fontFamily: "inherit",
                  width: "100%",
                  boxSizing: "border-box",
                }}
              />
            ) : (
              <TextInput
                value={customDate}
                onChangeText={setCustomDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={COLORS.muted}
                style={styles.pickerInput}
              />
            )}
          </View>

          <View style={styles.pickerField}>
            <Text style={styles.pickerLabel}>Time</Text>
            {Platform.OS === "web" ? (
              <input
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                style={{
                  backgroundColor: COLORS.recessed,
                  border: `1px solid ${COLORS.line}`,
                  borderRadius: 10,
                  padding: "8px 10px",
                  fontSize: 13,
                  color: COLORS.ink,
                  fontFamily: "inherit",
                  width: "100%",
                  boxSizing: "border-box",
                }}
              />
            ) : (
              <TextInput
                value={customTime}
                onChangeText={setCustomTime}
                placeholder="09:00"
                placeholderTextColor={COLORS.muted}
                style={styles.pickerInput}
              />
            )}
          </View>

          <Pressable
            onPress={() => void handleCreateCustomReminder()}
            style={styles.setCustomBtn}
          >
            <Ionicons
              name="calendar-outline"
              size={14}
              color={COLORS.accentInk}
            />
            <Text style={styles.setCustomBtnText}>Set Alert</Text>
          </Pressable>
        </View>
      </View>

      {feedback && (
        <View style={styles.feedbackBanner}>
          <Text style={styles.feedbackText}>{feedback}</Text>
        </View>
      )}

      {/* Grouped Upcoming Schedule */}
      {(dueThisWeek.length > 0 || dueLater.length > 0) && (
        <View
          style={[
            styles.scheduleGroups,
            isDesktop && styles.scheduleGroupsDesktop,
          ]}
        >
          <View style={[styles.groupCard, isDesktop && styles.colHalf]}>
            <Text style={styles.groupTitle}>
              This Week ({dueThisWeek.length})
            </Text>
            {dueThisWeek.length === 0 ? (
              <Text style={styles.emptyGroupText}>
                No bills due in the next 7 days.
              </Text>
            ) : (
              dueThisWeek.map(renderScheduleRow)
            )}
          </View>

          <View style={[styles.groupCard, isDesktop && styles.colHalf]}>
            <Text style={styles.groupTitle}>Later ({dueLater.length})</Text>
            {dueLater.length === 0 ? (
              <Text style={styles.emptyGroupText}>
                No later bills scheduled.
              </Text>
            ) : (
              dueLater.slice(0, 4).map(renderScheduleRow)
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  headerLeft: { gap: 2 },
  eyebrow: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  title: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.4,
  },

  kpiGrid: { gap: 10 },
  kpiGridDesktop: { flexDirection: "row", gap: 12 },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 2,
    ...SOFT_SHADOW,
  },
  kpiLabel: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  kpiValue: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  kpiSage: { color: COLORS.sage },

  emptyLedgerRemCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    ...SOFT_SHADOW,
  },
  emptyLedgerRemText: {
    color: COLORS.muted,
    fontSize: 13,
    fontFamily: FONTS.body,
    flex: 1,
  },

  templatesGrid: { gap: 10 },
  templatesGridDesktop: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  templateCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    gap: 5,
    ...SOFT_SHADOW,
  },
  templateCardDesktop: { width: "32.2%", minWidth: 230 },
  tplTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tplCategory: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  tplAmount: {
    color: COLORS.ink,
    fontSize: 15.5,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  tplTitle: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  tplSub: { color: COLORS.muted, fontSize: 12, fontFamily: FONTS.body },
  tplFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 4,
    gap: 8,
  },
  tplSuggest: {
    color: COLORS.sage,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
    flex: 1,
  },
  tplUnsetLabel: {
    color: COLORS.muted,
    fontWeight: "500",
  },
  tplActivateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  tplActiveBtn: {
    backgroundColor: COLORS.sageBg,
  },
  tplActivateText: {
    color: COLORS.accentInk,
    fontSize: 11.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  tplActiveText: {
    color: COLORS.sage,
  },
  inlineBillPicker: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    gap: 8,
  },
  inlinePickerInputs: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  inlineMiniInput: {
    flex: 1,
    paddingVertical: 6,
    fontSize: 12.5,
  },
  inlineMiniTime: {
    width: 82,
    paddingVertical: 6,
    fontSize: 12.5,
  },
  inlineSaveBtn: {
    backgroundColor: COLORS.sage,
    borderRadius: 999,
    paddingVertical: 7,
    alignItems: "center",
  },
  inlineSaveText: {
    color: COLORS.accentInk,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  schedulerCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
    ...SOFT_SHADOW,
  },
  cardLabel: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  customPickerRow: { gap: 10 },
  inlineFormDesktop: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  pickerField: { flex: 1, minWidth: 110, gap: 4 },
  titleField: { flex: 1.5 },
  amtField: { maxWidth: 110 },
  pickerLabel: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  pickerInput: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: COLORS.ink,
    fontSize: 13,
    fontFamily: FONTS.body,
  },
  setCustomBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  setCustomBtnText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  feedbackBanner: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 10,
    padding: 10,
  },
  feedbackText: {
    color: COLORS.sage,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  scheduleGroups: { gap: 12 },
  scheduleGroupsDesktop: { flexDirection: "row", gap: 12 },
  colHalf: { flex: 1 },
  groupCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
    ...SOFT_SHADOW,
  },
  groupTitle: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  emptyGroupText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontFamily: FONTS.body,
  },
  scheduleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    flexWrap: "wrap",
  },
  cardInfo: { flex: 1, minWidth: 140, gap: 2 },
  cardItem: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  cardMerchant: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },
  cardAmount: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  actionsRow: { flexDirection: "row", gap: 6 },
  testBtn: {
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  testBtnText: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  paidBtn: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  paidBtnText: {
    color: COLORS.sage,
    fontSize: 11.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
});
