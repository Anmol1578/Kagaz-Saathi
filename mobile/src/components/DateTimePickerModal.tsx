import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatDateDisplay(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const [y, m, day] = parts;
  const monthName = SHORT_MONTHS[(m - 1 + 12) % 12] ?? "";
  return `${day} ${monthName} ${y}`;
}

export function formatTime12h(time24: string): string {
  const [hRaw, mRaw] = time24.split(":").map(Number);
  const h24 = Number.isFinite(hRaw) ? hRaw : 9;
  const min = Number.isFinite(mRaw) ? mRaw : 0;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${pad2(h12)}:${pad2(min)} ${period}`;
}

function parse24hTo12h(time24: string): {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
} {
  const [hRaw, mRaw] = time24.split(":").map(Number);
  const h24 = Number.isFinite(hRaw) ? Math.max(0, Math.min(23, hRaw)) : 9;
  const minute = Number.isFinite(mRaw) ? Math.max(0, Math.min(59, mRaw)) : 0;
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, period };
}

function to24hString(
  hour12: number,
  minute: number,
  period: "AM" | "PM",
): string {
  let h24 = hour12 % 12;
  if (period === "PM") h24 += 12;
  return `${pad2(h24)}:${pad2(minute)}`;
}

interface DateTimePickerModalProps {
  visible: boolean;
  title?: string;
  initialDate: string; // YYYY-MM-DD
  initialTime: string; // HH:MM (24h)
  onClose: () => void;
  onConfirm: (dateIso: string, time24: string) => void;
}

export function DateTimePickerModal({
  visible,
  title = "Schedule Reminder",
  initialDate,
  initialTime,
  onClose,
  onConfirm,
}: DateTimePickerModalProps) {
  const todayIso = useMemo(() => toLocalIsoDate(new Date()), []);

  const [selectedDate, setSelectedDate] = useState(initialDate || todayIso);
  const [viewYear, setViewYear] = useState(() => {
    const y = Number((initialDate || todayIso).split("-")[0]);
    return Number.isFinite(y) ? y : new Date().getFullYear();
  });
  const [viewMonth, setViewMonth] = useState(() => {
    const m = Number((initialDate || todayIso).split("-")[1]);
    return Number.isFinite(m) ? m - 1 : new Date().getMonth();
  });

  const parsedInit = parse24hTo12h(initialTime || "09:00");
  const [hour12, setHour12] = useState<number>(parsedInit.hour12);
  const [minute, setMinute] = useState<number>(parsedInit.minute);
  const [hourText, setHourText] = useState<string>(pad2(parsedInit.hour12));
  const [minuteText, setMinuteText] = useState<string>(pad2(parsedInit.minute));
  const [period, setPeriod] = useState<"AM" | "PM">(parsedInit.period);

  useEffect(() => {
    if (!visible) return;
    const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : todayIso;
    setSelectedDate(safeDate);
    const [y, m] = safeDate.split("-").map(Number);
    if (Number.isFinite(y) && Number.isFinite(m)) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
    const p = parse24hTo12h(initialTime || "09:00");
    setHour12(p.hour12);
    setMinute(p.minute);
    setHourText(pad2(p.hour12));
    setMinuteText(pad2(p.minute));
    setPeriod(p.period);
  }, [visible, initialDate, initialTime, todayIso]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
      cells.push({ day: d, iso });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  function shiftMonth(delta: number) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  }

  function pickQuickDate(daysAhead: number) {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    const iso = toLocalIsoDate(d);
    setSelectedDate(iso);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }

  function stepHour(delta: number) {
    setHour12((prev) => {
      const next = prev + delta > 12 ? 1 : prev + delta < 1 ? 12 : prev + delta;
      setHourText(pad2(next));
      return next;
    });
  }

  function stepMinute(delta: number) {
    setMinute((prev) => {
      const next = (prev + delta + 60) % 60;
      setMinuteText(pad2(next));
      return next;
    });
  }

  function applyTimePreset(h12: number, min: number, p: "AM" | "PM") {
    setHour12(h12);
    setMinute(min);
    setHourText(pad2(h12));
    setMinuteText(pad2(min));
    setPeriod(p);
  }

  const time24 = to24hString(hour12, minute, period);
  const previewText = `${formatDateDisplay(selectedDate)} · ${pad2(hour12)}:${pad2(minute)} ${period}`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.eyebrow}>DATE & TIME</Text>
              <Text style={styles.title}>{title}</Text>
            </View>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={10}
              accessibilityLabel="Close calendar"
            >
              <Ionicons name="close" size={18} color={COLORS.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* Quick Date Shortcuts */}
            <View style={styles.quickRow}>
              {[
                { label: "Today", days: 0 },
                { label: "Tomorrow", days: 1 },
                { label: "In 2 days", days: 2 },
                { label: "Next week", days: 7 },
              ].map((q) => {
                const d = new Date();
                d.setDate(d.getDate() + q.days);
                const iso = toLocalIsoDate(d);
                const active = selectedDate === iso;
                return (
                  <Pressable
                    key={q.label}
                    onPress={() => pickQuickDate(q.days)}
                    style={[
                      styles.quickChip,
                      active && styles.quickChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.quickChipText,
                        active && styles.quickChipTextActive,
                      ]}
                    >
                      {q.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Calendar Card */}
            <View style={styles.calendarCard}>
              <View style={styles.monthHeader}>
                <Pressable
                  onPress={() => shiftMonth(-1)}
                  style={styles.monthNavBtn}
                  hitSlop={8}
                >
                  <Ionicons name="chevron-back" size={16} color={COLORS.ink} />
                </Pressable>
                <Text style={styles.monthTitle}>
                  {MONTHS[viewMonth]} {viewYear}
                </Text>
                <Pressable
                  onPress={() => shiftMonth(1)}
                  style={styles.monthNavBtn}
                  hitSlop={8}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={COLORS.ink}
                  />
                </Pressable>
              </View>

              <View style={styles.weekRow}>
                {WEEKDAYS.map((w) => (
                  <Text key={w} style={styles.weekdayLabel}>
                    {w}
                  </Text>
                ))}
              </View>

              <View style={styles.daysGrid}>
                {calendarCells.map((cell, idx) => {
                  if (!cell.day || !cell.iso) {
                    return <View key={`empty-${idx}`} style={styles.dayCell} />;
                  }
                  const isSelected = cell.iso === selectedDate;
                  const isToday = cell.iso === todayIso;
                  return (
                    <View key={cell.iso} style={styles.dayCell}>
                      <Pressable
                        onPress={() => setSelectedDate(cell.iso as string)}
                        style={[
                          styles.dayBtn,
                          isToday && !isSelected && styles.dayBtnToday,
                          isSelected && styles.dayBtnSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            isToday && !isSelected && styles.dayTextToday,
                            isSelected && styles.dayTextSelected,
                          ]}
                        >
                          {cell.day}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* Time + AM/PM Section */}
            <View style={styles.timeCard}>
              <View style={styles.timeHeaderRow}>
                <View style={styles.timeTitleWrap}>
                  <Ionicons
                    name="time-outline"
                    size={15}
                    color={COLORS.accent}
                  />
                  <Text style={styles.sectionTitle}>Reminder Time</Text>
                </View>
                <Text style={styles.timePreviewBadge}>
                  {pad2(hour12)}:{pad2(minute)} {period}
                </Text>
              </View>

              {/* Stepper Row: Hour : Minute + AM / PM Toggle */}
              <View style={styles.stepperRow}>
                {/* Hour */}
                <View style={styles.stepperBox}>
                  <Pressable
                    onPress={() => stepHour(1)}
                    style={styles.stepArrowBtn}
                  >
                    <Ionicons
                      name="chevron-up"
                      size={16}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  <TextInput
                    value={hourText}
                    onChangeText={(txt) => {
                      const digits = txt.replace(/\D/g, "").slice(0, 2);
                      setHourText(digits);
                      if (digits) {
                        const n = Number(digits);
                        if (n >= 1 && n <= 12) setHour12(n);
                      }
                    }}
                    onBlur={() => {
                      const n = Number(hourText);
                      const valid =
                        Number.isFinite(n) && n >= 1 && n <= 12 ? n : hour12;
                      setHour12(valid);
                      setHourText(pad2(valid));
                    }}
                    keyboardType="number-pad"
                    maxLength={2}
                    selectTextOnFocus
                    style={styles.stepperInput}
                    accessibilityLabel="Hour"
                  />
                  <Pressable
                    onPress={() => stepHour(-1)}
                    style={styles.stepArrowBtn}
                  >
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  <Text style={styles.stepperCaption}>Hour</Text>
                </View>

                <Text style={styles.colonSep}>:</Text>

                {/* Minute */}
                <View style={styles.stepperBox}>
                  <Pressable
                    onPress={() => stepMinute(1)}
                    style={styles.stepArrowBtn}
                  >
                    <Ionicons
                      name="chevron-up"
                      size={16}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  <TextInput
                    value={minuteText}
                    onChangeText={(txt) => {
                      const digits = txt.replace(/\D/g, "").slice(0, 2);
                      setMinuteText(digits);
                      if (digits) {
                        const n = Number(digits);
                        if (n >= 0 && n <= 59) setMinute(n);
                      }
                    }}
                    onBlur={() => {
                      const n = Number(minuteText);
                      const valid =
                        Number.isFinite(n) && n >= 0 && n <= 59 ? n : minute;
                      setMinute(valid);
                      setMinuteText(pad2(valid));
                    }}
                    keyboardType="number-pad"
                    maxLength={2}
                    selectTextOnFocus
                    style={styles.stepperInput}
                    accessibilityLabel="Minute"
                  />
                  <Pressable
                    onPress={() => stepMinute(-1)}
                    style={styles.stepArrowBtn}
                  >
                    <Ionicons
                      name="chevron-down"
                      size={16}
                      color={COLORS.accent}
                    />
                  </Pressable>
                  <Text style={styles.stepperCaption}>Min</Text>
                </View>

                {/* Explicit AM / PM Toggle */}
                <View style={styles.ampmColumn}>
                  {(["AM", "PM"] as const).map((p) => {
                    const active = period === p;
                    return (
                      <Pressable
                        key={p}
                        onPress={() => setPeriod(p)}
                        style={[
                          styles.ampmBtn,
                          active && styles.ampmBtnActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.ampmText,
                            active && styles.ampmTextActive,
                          ]}
                        >
                          {p}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Quick Time Presets */}
              <View style={styles.presetRow}>
                {[
                  { label: "9:00 AM", h: 9, m: 0, p: "AM" as const },
                  { label: "12:30 PM", h: 12, m: 30, p: "PM" as const },
                  { label: "6:00 PM", h: 6, m: 0, p: "PM" as const },
                  { label: "9:00 PM", h: 9, m: 0, p: "PM" as const },
                ].map((preset) => {
                  const active =
                    hour12 === preset.h &&
                    minute === preset.m &&
                    period === preset.p;
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() =>
                        applyTimePreset(preset.h, preset.m, preset.p)
                      }
                      style={[
                        styles.presetChip,
                        active && styles.presetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          active && styles.presetChipTextActive,
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </ScrollView>

          {/* Footer Summary & Actions */}
          <View style={styles.footer}>
            <View style={styles.summaryPill}>
              <Ionicons
                name="calendar-outline"
                size={14}
                color={COLORS.accent}
              />
              <Text style={styles.summaryText}>{previewText}</Text>
            </View>

            <View style={styles.footerActions}>
              <Pressable onPress={onClose} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => onConfirm(selectedDate, time24)}
                style={styles.confirmBtn}
              >
                <Ionicons
                  name="checkmark"
                  size={15}
                  color={COLORS.accentInk}
                />
                <Text style={styles.confirmBtnText}>Set Reminder</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(31, 27, 25, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "92%",
    backgroundColor: COLORS.bg,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: "hidden",
    ...SOFT_SHADOW,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  headerTextWrap: { gap: 2 },
  eyebrow: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.9,
    color: COLORS.accent,
    fontFamily: FONTS.body,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: COLORS.ink,
    fontFamily: FONTS.display,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.recessed,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  scrollBody: {
    padding: 16,
    gap: 12,
  },
  quickRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  quickChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.muted,
    fontFamily: FONTS.body,
  },
  quickChipTextActive: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  calendarCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 12,
    gap: 8,
  },
  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  monthNavBtn: {
    width: 30,
    height: 30,
    borderRadius: 999,
    backgroundColor: COLORS.recessed,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: {
    fontSize: 14.5,
    fontWeight: "800",
    color: COLORS.ink,
    fontFamily: FONTS.display,
  },
  weekRow: {
    flexDirection: "row",
  },
  weekdayLabel: {
    width: "14.2857%",
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.muted,
    fontFamily: FONTS.body,
    paddingVertical: 4,
  },
  daysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    width: "14.2857%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 2,
  },
  dayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  dayBtnToday: {
    borderWidth: 1.5,
    borderColor: COLORS.accent,
  },
  dayBtnSelected: {
    backgroundColor: COLORS.accent,
  },
  dayText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.ink,
    fontFamily: FONTS.body,
  },
  dayTextToday: {
    color: COLORS.accent,
    fontWeight: "800",
  },
  dayTextSelected: {
    color: COLORS.accentInk,
    fontWeight: "800",
  },
  timeCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 14,
    gap: 12,
  },
  timeHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timeTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    color: COLORS.ink,
    fontFamily: FONTS.body,
  },
  timePreviewBadge: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontFamily: FONTS.mono,
  },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 4,
  },
  stepperBox: {
    alignItems: "center",
    backgroundColor: COLORS.recessed,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 8,
    paddingVertical: 6,
    width: 74,
  },
  stepArrowBtn: {
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  stepperInput: {
    fontSize: 24,
    fontWeight: "800",
    color: COLORS.ink,
    fontFamily: FONTS.mono,
    lineHeight: 28,
    textAlign: "center",
    width: 48,
    maxWidth: 48,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  stepperCaption: {
    fontSize: 10,
    fontWeight: "600",
    color: COLORS.muted,
    fontFamily: FONTS.body,
    marginTop: 2,
  },
  colonSep: {
    fontSize: 24,
    fontWeight: "800",
    color: COLORS.ink,
    marginBottom: 12,
  },
  ampmColumn: {
    gap: 6,
  },
  ampmBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLORS.recessed,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
  ampmBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  ampmText: {
    fontSize: 13,
    fontWeight: "800",
    color: COLORS.muted,
    fontFamily: FONTS.body,
  },
  ampmTextActive: {
    color: COLORS.accentInk,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "center",
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.recessed,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  presetChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  presetChipText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: COLORS.muted,
    fontFamily: FONTS.body,
  },
  presetChipTextActive: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    gap: 10,
  },
  summaryPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.accentSoft,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  summaryText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: COLORS.accent,
    fontFamily: FONTS.body,
  },
  footerActions: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: COLORS.recessed,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: COLORS.ink,
    fontFamily: FONTS.body,
  },
  confirmBtn: {
    flex: 2,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtnText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: COLORS.accentInk,
    fontFamily: FONTS.body,
  },
});
