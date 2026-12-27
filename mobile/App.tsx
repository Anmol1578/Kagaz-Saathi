import { StatusBar } from "expo-status-bar";
import React, { useEffect, useRef, useState } from "react";
import { Platform, SafeAreaView, StyleSheet } from "react-native";
import { BillDetailModal } from "./src/components/BillDetailModal";
import { COLORS, MANROPE_FONTS_URL } from "./src/constants/theme";
import { HomeScreen } from "./src/screens/HomeScreen";
import {
  addBillToLedger,
  clearPaidBillsFromLedger,
  DEFAULT_PREFERENCES,
  findDuplicateBill,
  loadBills,
  loadPreferences,
  removeBillFromLedger,
  saveBills,
  savePreferences,
  toggleBillPaidInLedger,
  updateBillInLedger,
  type PlaybackPace,
  type UserPreferences,
} from "./src/services/storage";
import type { Bill, SortOption, SupportedLanguage } from "./src/types/bill";

export default function App() {
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [bills, setBills] = useState<Bill[]>([]);
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [startInEditMode, setStartInEditMode] = useState(false);

  const [pendingDuplicate, setPendingDuplicate] = useState<Bill | null>(null);
  const [undoItem, setUndoItem] = useState<Bill | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadBills().then(setBills);
    void loadPreferences().then(setPrefs);

    if (Platform.OS === "web" && typeof document !== "undefined") {
      const existing = document.getElementById("kagazsaathi-fonts");
      if (existing) existing.remove();
      const link = document.createElement("link");
      link.id = "kagazsaathi-fonts";
      link.rel = "stylesheet";
      link.href = MANROPE_FONTS_URL;
      document.head.appendChild(link);
      document.title = "KagazSaathi — Voice-First Bill & Expense Workspace";
    }

    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  function updatePrefs(patch: Partial<UserPreferences>) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      void savePreferences(next);
      return next;
    });
  }

  async function handleAddBill(bill: Bill, force = false) {
    if (!force && findDuplicateBill(bills, bill)) {
      setPendingDuplicate(bill);
      return;
    }
    setPendingDuplicate(null);
    const updated = await addBillToLedger(bill);
    setBills(updated);
  }

  async function handleConfirmDuplicate() {
    if (!pendingDuplicate) return;
    const uniqueBill: Bill = {
      ...pendingDuplicate,
      id: `${pendingDuplicate.id}-${Date.now().toString().slice(-4)}`,
    };
    setPendingDuplicate(null);
    const updated = await addBillToLedger(uniqueBill);
    setBills(updated);
  }

  async function handleDeleteBill(id: string): Promise<Bill[]> {
    const target = bills.find((b) => b.id === id) ?? null;
    const updated = await removeBillFromLedger(id);
    setBills(updated);
    if (selectedBill?.id === id) {
      setSelectedBill(null);
    }

    if (target) {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoItem(target);
      undoTimerRef.current = setTimeout(() => {
        setUndoItem(null);
      }, 4200);
    }

    return updated;
  }

  async function handleUndoDelete() {
    if (!undoItem) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    const restored = [undoItem, ...bills.filter((b) => b.id !== undoItem.id)];
    setUndoItem(null);
    await saveBills(restored);
    setBills(restored);
  }

  async function handleTogglePaid(id: string) {
    const updated = await toggleBillPaidInLedger(id);
    setBills(updated);
    if (selectedBill?.id === id) {
      const refreshed = updated.find((b) => b.id === id) ?? null;
      setSelectedBill(refreshed);
    }
  }

  async function handleClearPaid() {
    const updated = await clearPaidBillsFromLedger();
    setBills(updated);
    if (selectedBill?.paid) {
      setSelectedBill(null);
    }
  }

  async function handleUpdateBill(updatedBill: Bill) {
    const updated = await updateBillInLedger(updatedBill);
    setBills(updated);
    setSelectedBill(updatedBill);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <HomeScreen
        bills={bills}
        selectedLanguage={prefs.selectedLanguage}
        monthlyBudget={prefs.monthlyBudget}
        sortBy={prefs.sortBy}
        playbackPace={prefs.playbackPace}
        pendingDuplicate={pendingDuplicate}
        undoItem={undoItem}
        onSelectLanguage={(selectedLanguage: SupportedLanguage) =>
          updatePrefs({ selectedLanguage })
        }
        onChangeBudget={(monthlyBudget: number) =>
          updatePrefs({ monthlyBudget })
        }
        onChangeSort={(sortBy: SortOption) => updatePrefs({ sortBy })}
        onChangePace={(playbackPace: PlaybackPace) =>
          updatePrefs({ playbackPace })
        }
        onAddBill={(bill) => handleAddBill(bill, false)}
        onConfirmDuplicate={handleConfirmDuplicate}
        onDismissDuplicate={() => setPendingDuplicate(null)}
        onDeleteBill={handleDeleteBill}
        onUndoDelete={handleUndoDelete}
        onTogglePaid={handleTogglePaid}
        onClearPaid={handleClearPaid}
        onUpdateBill={handleUpdateBill}
        onSelectBill={(bill) => {
          setStartInEditMode(false);
          setSelectedBill(bill);
        }}
        onEditBill={(bill) => {
          setStartInEditMode(true);
          setSelectedBill(bill);
        }}
      />
      <BillDetailModal
        bill={selectedBill}
        selectedLanguage={prefs.selectedLanguage}
        startInEditMode={startInEditMode}
        onClose={() => {
          setStartInEditMode(false);
          setSelectedBill(null);
        }}
        onDeleteBill={handleDeleteBill}
        onTogglePaid={handleTogglePaid}
        onUpdateBill={handleUpdateBill}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
});
