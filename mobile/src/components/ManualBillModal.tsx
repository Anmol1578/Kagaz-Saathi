import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { COLORS, FONTS } from "../constants/theme";
import type { Bill, BillCategory, SupportedLanguage } from "../types/bill";

interface ManualBillModalProps {
  visible: boolean;
  selectedLanguage: SupportedLanguage;
  initialPreset?: { category?: BillCategory; item?: string } | null;
  onClose: () => void;
  onSaveBill: (bill: Bill) => Promise<void>;
}

const CATEGORIES: BillCategory[] = [
  "Utility",
  "Grocery",
  "Medical",
  "Shopping",
  "Rent",
  "Other",
];

const BILL_TYPES = [
  "Monthly Bill",
  "UPI Receipt",
  "One-time Purchase",
  "Notice",
  "Subscription",
  "Custom",
];

export function ManualBillModal({
  visible,
  selectedLanguage,
  initialPreset,
  onClose,
  onSaveBill,
}: ManualBillModalProps) {
  const [item, setItem] = useState("");
  const [merchant, setMerchant] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [category, setCategory] = useState<BillCategory>("Utility");
  const [customCategory, setCustomCategory] = useState("");
  const [billType, setBillType] = useState("Monthly Bill");
  const [customBillType, setCustomBillType] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [latePenalty, setLatePenalty] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && initialPreset) {
      if (initialPreset.category) setCategory(initialPreset.category);
      if (initialPreset.item) setItem(initialPreset.item);
    }
  }, [visible, initialPreset]);

  function resetForm() {
    setItem("");
    setMerchant("");
    setAmountStr("");
    setCategory("Utility");
    setCustomCategory("");
    setBillType("Monthly Bill");
    setCustomBillType("");
    setDueDate("");
    setLatePenalty("");
    setFormError(null);
  }

  async function handleSubmit() {
    const trimmedItem = item.trim();
    const trimmedMerchant = merchant.trim() || "Self Entered";
    const parsedAmount = Number(amountStr.replace(/[^\d.]/g, ""));

    if (!trimmedItem) {
      setFormError("Please enter what product or bill this is.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Please enter a valid amount in ₹.");
      return;
    }

    const finalType =
      billType === "Custom"
        ? customBillType.trim() || "Custom Bill"
        : billType;
    const finalCustomCat = customCategory.trim() || undefined;
    const cleanDue = dueDate.trim() || null;
    const cleanPenalty = latePenalty.trim() || null;

    const formattedAmt = parsedAmount.toLocaleString("en-IN");
    const dueSentence = cleanDue ? ` Aakhiri tarikh ${cleanDue} hai.` : "";
    const penaltySentence = cleanPenalty
      ? ` Late fee: ${cleanPenalty}.`
      : "";
    const hindiLine = `${trimmedMerchant} ka ${trimmedItem} (${finalType}) ${formattedAmt} rupaye ka hai.${dueSentence}${penaltySentence}`;

    const newBill: Bill = {
      id: `manual-${Date.now()}`,
      merchant: trimmedMerchant,
      item: trimmedItem,
      category,
      customCategory: finalCustomCat,
      billType: finalType,
      amount: parsedAmount,
      previousArrears: null,
      currentCharges: parsedAmount,
      dueDate: cleanDue,
      latePenalty: cleanPenalty,
      hindiLine,
      targetLanguage: selectedLanguage,
      pipelineMode: "fallback",
      addedAt: new Date().toISOString(),
    };

    setSaving(true);
    try {
      await onSaveBill(newBill);
      resetForm();
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Could not save manual bill.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>Manual entry</Text>
              <Text style={styles.title}>Add bill or expense</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <Ionicons name="close" size={20} color={COLORS.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Item / bill name *</Text>
              <TextInput
                value={item}
                onChangeText={setItem}
                placeholder="e.g. Home Wi-Fi, House Rent, Milk & Groceries"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />
            </View>

            <View style={styles.rowFields}>
              <View style={[styles.fieldGroup, styles.halfField]}>
                <Text style={styles.label}>Merchant / store</Text>
                <TextInput
                  value={merchant}
                  onChangeText={setMerchant}
                  placeholder="e.g. JioFiber, Amazon"
                  placeholderTextColor={COLORS.muted}
                  style={styles.input}
                />
              </View>

              <View style={[styles.fieldGroup, styles.halfField]}>
                <Text style={styles.label}>Amount (₹) *</Text>
                <TextInput
                  value={amountStr}
                  onChangeText={setAmountStr}
                  keyboardType="numeric"
                  placeholder="e.g. 1499"
                  placeholderTextColor={COLORS.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Category</Text>
              <View style={styles.chipsWrap}>
                {CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                value={customCategory}
                onChangeText={setCustomCategory}
                placeholder="Optional custom label (e.g. Education, Travel, EMI)"
                placeholderTextColor={COLORS.muted}
                style={[styles.input, styles.subInput]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Bill type</Text>
              <View style={styles.chipsWrap}>
                {BILL_TYPES.map((t) => {
                  const active = billType === t;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => setBillType(t)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          active && styles.chipTextActive,
                        ]}
                      >
                        {t}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {billType === "Custom" && (
                <TextInput
                  value={customBillType}
                  onChangeText={setCustomBillType}
                  placeholder="Type your custom bill type (e.g. Society Maintenance)"
                  placeholderTextColor={COLORS.muted}
                  style={[styles.input, styles.subInput]}
                />
              )}
            </View>

            <View style={styles.rowFields}>
              <View style={[styles.fieldGroup, styles.halfField]}>
                <Text style={styles.label}>Due date (optional)</Text>
                {Platform.OS === "web" ? (
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    style={{
                      backgroundColor: COLORS.cardElevated,
                      border: `1px solid ${COLORS.line}`,
                      borderRadius: 8,
                      padding: "10px 12px",
                      fontSize: 14,
                      color: COLORS.ink,
                      fontFamily: "inherit",
                      width: "100%",
                      boxSizing: "border-box",
                    }}
                  />
                ) : (
                  <TextInput
                    value={dueDate}
                    onChangeText={setDueDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                  />
                )}
              </View>

              <View style={[styles.fieldGroup, styles.halfField]}>
                <Text style={styles.label}>Late penalty (optional)</Text>
                <TextInput
                  value={latePenalty}
                  onChangeText={setLatePenalty}
                  placeholder="e.g. ₹200 or 5%"
                  placeholderTextColor={COLORS.muted}
                  style={styles.input}
                />
              </View>
            </View>

            {formError && <Text style={styles.errorText}>{formError}</Text>}

            <Pressable
              disabled={saving}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => [
                styles.saveBtn,
                pressed && styles.pressedOpacity,
              ]}
            >
              <Ionicons name="checkmark" size={18} color={COLORS.accentInk} />
              <Text style={styles.saveBtnText}>
                {saving ? "Saving..." : "Save bill to ledger"}
              </Text>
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
    backgroundColor: "rgba(20, 20, 19, 0.48)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: 1,
    borderColor: COLORS.line,
    width: "100%",
    maxWidth: 560,
    maxHeight: "92%",
    paddingTop: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 22,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  eyebrow: {
    color: COLORS.muted,
    fontSize: 12,
    fontFamily: FONTS.body,
  },
  title: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "600",
    fontFamily: FONTS.display,
  },
  closeBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 8,
    padding: 8,
  },
  scrollContent: { padding: 20, gap: 16, paddingBottom: 34 },
  fieldGroup: { gap: 6 },
  rowFields: { flexDirection: "row", gap: 10 },
  halfField: { flex: 1 },
  label: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  input: {
    backgroundColor: COLORS.cardElevated,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.ink,
    fontSize: 14,
    fontFamily: FONTS.body,
  },
  subInput: { marginTop: 4 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  chipText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  chipTextActive: { color: COLORS.accent },
  errorText: { color: COLORS.danger, fontSize: 13, fontFamily: FONTS.body },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 8,
    paddingVertical: 14,
    marginTop: 4,
  },
  pressedOpacity: { opacity: 0.85 },
  saveBtnText: {
    color: COLORS.accentInk,
    fontSize: 14.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
});
