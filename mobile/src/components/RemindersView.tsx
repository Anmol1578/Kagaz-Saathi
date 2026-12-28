import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";
import {
  DateTimePickerModal,
  formatDateDisplay,
  formatTime12h,
} from "./DateTimePickerModal";
import {
  cancelScheduledReminder,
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
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
  const [feedback, setFeedback] = useState<{
    text: string;
    kind: "success" | "error";
  } | null>(null);

  // Calendar + AM/PM Time Picker modal target
  const [pickerTarget, setPickerTarget] = useState<
    { kind: "custom" } | { kind: "bill"; bill: Bill } | null
  >(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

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

  function getBillInitialDateTime(bill: Bill): { dateIso: string; time24: string } {
    if (bill.reminderAt) {
      const d = new Date(bill.reminderAt);
      if (!Number.isNaN(d.getTime())) {
        const dateIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const time24 = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
        return { dateIso, time24 };
      }
    }
    return {
      dateIso: bill.dueDate ?? getDefaultDateIso(2),
      time24: "09:00",
    };
  }

  async function handleSaveBillReminder(
    bill: Bill,
    dateIso: string,
    time24: string,
  ) {
    const target = new Date(`${dateIso}T${time24}:00`);
    try {
      const res = await scheduleCustomDateTimeReminder(bill, target);
      await onUpdateBill({
        ...bill,
        notificationId: res.notificationId,
        reminderAt: res.reminderAt,
      });
      setPickerTarget(null);
      setFeedback({
        text: `Reminder set for "${bill.item}" — ${res.message}`,
        kind: "success",
      });
    } catch (err) {
      setFeedback({
        text:
          err instanceof Error
            ? err.message
            : "Please select a valid date and time.",
        kind: "error",
      });
    }
  }

  async function handleCancelBillReminder(bill: Bill) {
    try {
      await cancelScheduledReminder(bill.notificationId);
      await onUpdateBill({
        ...bill,
        notificationId: null,
        reminderAt: null,
      });
      setFeedback({
        text: `Reminder cancelled for "${bill.item}".`,
        kind: "success",
      });
    } catch (err) {
      setFeedback({
        text:
          err instanceof Error ? err.message : "Could not cancel reminder.",
        kind: "error",
      });
    }
  }

  async function handleCreateCustomReminder() {
    const title = newTitle.trim();
    const amount = Number(newAmount.replace(/[^\d.]/g, ""));
    if (!title) {
      setFeedback({ text: "Enter a reminder title first.", kind: "error" });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ text: "Enter a valid rupee amount.", kind: "error" });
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
      setFeedback({ text: res.message, kind: "success" });
    } catch (err) {
      setFeedback({
        text:
          err instanceof Error
            ? err.message
            : "Please enter a valid date and time.",
        kind: "error",
      });
    }
  }

  async function handleTest5s(bill: Bill) {
    try {
      const res = await scheduleTestReminderIn5s(bill);
      await onUpdateBill({ ...bill, notificationId: res.notificationId });
      setFeedback({ text: res.message, kind: "success" });
    } catch (err) {
      setFeedback({
        text:
          err instanceof Error ? err.message : "Could not schedule test alert.",
        kind: "error",
      });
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
        <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
          <Text style={styles.kpiLabel}>Active Reminders</Text>
          <Text style={[styles.kpiValue, !isDesktop && styles.kpiValueMobile]}>
            {activeRemindersCount}
          </Text>
        </View>
        <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
          <Text style={styles.kpiLabel}>Due Within 7 Days</Text>
          <Text style={[styles.kpiValue, !isDesktop && styles.kpiValueMobile]}>
            {dueThisWeek.length}
          </Text>
        </View>
        <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
          <Text style={styles.kpiLabel}>Potential Fees Avoided</Text>
          <Text
            style={[
              styles.kpiValue,
              styles.kpiSage,
              !isDesktop && styles.kpiValueMobile,
            ]}
          >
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
            !isDesktop && styles.templatesGridMobile,
            isDesktop && styles.templatesGridDesktop,
          ]}
        >
          {unpaidLedgerBills.map((bill) => {
            const isActive = Boolean(bill.notificationId);
            const reminderMs = bill.reminderAt
              ? new Date(bill.reminderAt).getTime()
              : NaN;
            const isCompleted =
              isActive && Number.isFinite(reminderMs) && reminderMs <= nowMs;
            const formattedTime =
              isActive && bill.reminderAt
                ? new Date(bill.reminderAt).toLocaleString("en-IN", {
                    day: "numeric",
                    month: "short",
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: true,
                  })
                : "";
            const statusLabel = isActive
              ? isCompleted
                ? `Notified · ${formattedTime}`
                : `Active · ${formattedTime}`
              : "No reminder set";

            if (!isDesktop) {
              return (
                <View key={`act-${bill.id}`} style={styles.mobileRemCard}>
                  <View style={styles.mobileRemLeft}>
                    <View style={styles.mobileRemTopLine}>
                      <Text style={styles.mobileRemTitle} numberOfLines={1}>
                        {bill.item}
                      </Text>
                      <Text style={styles.mobileRemAmt}>
                        ₹{bill.amount.toLocaleString("en-IN")}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.mobileRemSub,
                        isActive &&
                          (isCompleted
                            ? styles.mobileRemSubDone
                            : styles.mobileRemSubActive),
                      ]}
                      numberOfLines={1}
                    >
                      {isActive
                        ? statusLabel
                        : `${bill.customCategory || bill.category} · ${bill.dueDate ? `Due ${bill.dueDate}` : "No reminder set"}`}
                    </Text>
                  </View>

                  <View style={styles.remPillGroup}>
                    <Pressable
                      onPress={() => setPickerTarget({ kind: "bill", bill })}
                      style={[
                        styles.mobileRemBtn,
                        isActive &&
                          (isCompleted
                            ? styles.completedPill
                            : styles.remindedPill),
                      ]}
                    >
                      <Ionicons
                        name={
                          isActive
                            ? isCompleted
                              ? "checkmark-done"
                              : "notifications"
                            : "calendar-outline"
                        }
                        size={14}
                        color={
                          isActive
                            ? isCompleted
                              ? COLORS.sage
                              : COLORS.accent
                            : COLORS.accentInk
                        }
                      />
                      <Text
                        style={[
                          styles.mobileRemBtnText,
                          isActive &&
                            (isCompleted
                              ? styles.completedPillText
                              : styles.remindedPillText),
                        ]}
                      >
                        {isActive
                          ? isCompleted
                            ? "Delivered"
                            : "Active"
                          : "Remind"}
                      </Text>
                    </Pressable>
                    {isActive && (
                      <Pressable
                        onPress={() => void handleCancelBillReminder(bill)}
                        style={styles.cancelRemIconBtn}
                        hitSlop={6}
                        accessibilityLabel={`Cancel reminder for ${bill.item}`}
                      >
                        <Ionicons name="close" size={14} color={COLORS.muted} />
                      </Pressable>
                    )}
                  </View>
                </View>
              );
            }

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
                      isCompleted && styles.tplDoneLabel,
                    ]}
                    numberOfLines={1}
                  >
                    {statusLabel}
                  </Text>
                  <View style={styles.remPillGroup}>
                    <Pressable
                      onPress={() => setPickerTarget({ kind: "bill", bill })}
                      style={[
                        styles.tplActivateBtn,
                        isActive &&
                          (isCompleted
                            ? styles.completedPill
                            : styles.remindedPill),
                      ]}
                    >
                      <Ionicons
                        name={
                          isActive
                            ? isCompleted
                              ? "checkmark-done"
                              : "notifications"
                            : "calendar-outline"
                        }
                        size={14}
                        color={
                          isActive
                            ? isCompleted
                              ? COLORS.sage
                              : COLORS.accent
                            : COLORS.accentInk
                        }
                      />
                      <Text
                        style={[
                          styles.tplActivateText,
                          isActive &&
                            (isCompleted
                              ? styles.completedPillText
                              : styles.remindedPillText),
                        ]}
                      >
                        {isActive
                          ? isCompleted
                            ? "Delivered"
                            : "Active"
                          : "Set reminder"}
                      </Text>
                    </Pressable>
                    {isActive && (
                      <Pressable
                        onPress={() => void handleCancelBillReminder(bill)}
                        style={styles.cancelRemIconBtn}
                        hitSlop={6}
                        accessibilityLabel={`Cancel reminder for ${bill.item}`}
                      >
                        <Ionicons name="close" size={14} color={COLORS.muted} />
                      </Pressable>
                    )}
                  </View>
                </View>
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
            <Pressable
              onPress={() => setPickerTarget({ kind: "custom" })}
              style={styles.pickerPillBtn}
            >
              <Ionicons
                name="calendar-outline"
                size={14}
                color={COLORS.accent}
              />
              <Text style={styles.pickerPillText} numberOfLines={1}>
                {formatDateDisplay(customDate)}
              </Text>
            </Pressable>
          </View>

          <View style={styles.pickerField}>
            <Text style={styles.pickerLabel}>Time (AM/PM)</Text>
            <Pressable
              onPress={() => setPickerTarget({ kind: "custom" })}
              style={styles.pickerPillBtn}
            >
              <Ionicons name="time-outline" size={14} color={COLORS.accent} />
              <Text style={styles.pickerPillText} numberOfLines={1}>
                {formatTime12h(customTime)}
              </Text>
            </Pressable>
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
        <View
          style={[
            styles.feedbackBanner,
            feedback.kind === "error" && styles.feedbackErrorBanner,
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              feedback.kind === "error" && styles.feedbackErrorText,
            ]}
          >
            {feedback.text}
          </Text>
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
      {/* Calendar + AM/PM Time Picker Modal */}
      {(() => {
        const billInit =
          pickerTarget?.kind === "bill"
            ? getBillInitialDateTime(pickerTarget.bill)
            : null;
        return (
          <DateTimePickerModal
            visible={pickerTarget !== null}
            title={
              pickerTarget?.kind === "bill"
                ? `Remind: ${pickerTarget.bill.item}`
                : "Select Reminder Date & Time"
            }
            initialDate={billInit ? billInit.dateIso : customDate}
            initialTime={billInit ? billInit.time24 : customTime}
            onClose={() => setPickerTarget(null)}
            onConfirm={(dateIso, time24) => {
              if (pickerTarget?.kind === "bill") {
                void handleSaveBillReminder(pickerTarget.bill, dateIso, time24);
              } else {
                setCustomDate(dateIso);
                setCustomTime(time24);
                setPickerTarget(null);
              }
            }}
          />
        );
      })()}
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

  kpiGrid: { flexDirection: "row", gap: 8 },
  kpiGridDesktop: { flexDirection: "row", gap: 12 },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 2,
    ...SOFT_SHADOW,
  },
  kpiCardMobile: {
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  kpiLabel: {
    color: COLORS.muted,
    fontSize: 10.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  kpiValue: {
    color: COLORS.ink,
    fontSize: 17,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  kpiValueMobile: {
    fontSize: 15,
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
  templatesGridMobile: { gap: 6 },
  templatesGridDesktop: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  mobileRemCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    ...SOFT_SHADOW,
  },
  mobileRemLeft: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  mobileRemTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  mobileRemTitle: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  mobileRemAmt: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: "800",
    fontFamily: FONTS.mono,
  },
  mobileRemSub: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "500",
    lineHeight: 17,
    fontFamily: FONTS.body,
  },
  mobileRemSubActive: {
    color: COLORS.accent,
    fontWeight: "600",
  },
  mobileRemSubDone: {
    color: COLORS.sage,
    fontWeight: "600",
  },
  mobileRemBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  mobileRemBtnText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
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
  tplDoneLabel: {
    color: COLORS.sage,
    fontWeight: "600",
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
  remindedPill: {
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: "rgba(109, 40, 73, 0.25)",
  },
  completedPill: {
    backgroundColor: COLORS.sageBg,
    borderWidth: 1,
    borderColor: "rgba(42, 89, 62, 0.28)",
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
  remindedPillText: {
    color: COLORS.accent,
    fontWeight: "800",
  },
  completedPillText: {
    color: COLORS.sage,
    fontWeight: "800",
  },
  remPillGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cancelRemIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.recessed,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  pickerPillText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "600",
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
  feedbackErrorBanner: {
    backgroundColor: COLORS.dangerBg,
  },
  feedbackText: {
    color: COLORS.sage,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  feedbackErrorText: {
    color: COLORS.danger,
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
