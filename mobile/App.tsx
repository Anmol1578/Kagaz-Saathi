import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { COLORS } from "./src/constants/theme";
import { BreakdownScreen } from "./src/screens/BreakdownScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { RemindersScreen } from "./src/screens/RemindersScreen";
import {
  loadSavedBills,
  saveBillReminder,
  toggleBillPaid,
} from "./src/services/storage";
import type {
  BillAnalysis,
  SavedBill,
  SupportedLanguage,
} from "./src/types/bill";

type TabKey = "scan" | "breakdown" | "reminders";

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("scan");
  const [selectedLanguage, setSelectedLanguage] =
    useState<SupportedLanguage>("hi-IN");
  const [currentBill, setCurrentBill] = useState<BillAnalysis | null>(null);
  const [savedBills, setSavedBills] = useState<SavedBill[]>([]);

  useEffect(() => {
    void loadSavedBills().then(setSavedBills);
  }, []);

  function handleAnalysisComplete(analysis: BillAnalysis) {
    setCurrentBill(analysis);
    setActiveTab("breakdown");
  }

  async function handleSaveReminder(
    bill: BillAnalysis,
    notificationId: string | null,
  ) {
    const updated = await saveBillReminder(bill, notificationId);
    setSavedBills(updated);
  }

  async function handleTogglePaid(id: string) {
    const updated = await toggleBillPaid(id);
    setSavedBills(updated);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.headerTitle}>KagazSaathi</Text>
        <Text style={styles.headerBadge}>Sarvam AI</Text>
      </View>

      <View style={styles.body}>
        {activeTab === "scan" && (
          <HomeScreen
            selectedLanguage={selectedLanguage}
            onSelectLanguage={setSelectedLanguage}
            onAnalysisComplete={handleAnalysisComplete}
          />
        )}
        {activeTab === "breakdown" && (
          <BreakdownScreen
            bill={currentBill}
            onSaveReminder={handleSaveReminder}
            onGoToScan={() => setActiveTab("scan")}
          />
        )}
        {activeTab === "reminders" && (
          <RemindersScreen
            bills={savedBills}
            onTogglePaid={handleTogglePaid}
          />
        )}
      </View>

      <View style={styles.tabBar}>
        {(
          [
            { key: "scan", label: "Scan" },
            { key: "breakdown", label: "Breakdown" },
            {
              key: "reminders",
              label: `Reminders (${savedBills.filter((b) => !b.paid).length})`,
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.tabItem, active && styles.tabItemActive]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.cardBorder,
  },
  headerTitle: { color: COLORS.text, fontSize: 22, fontWeight: "800" },
  headerBadge: {
    color: COLORS.primary,
    backgroundColor: "rgba(249, 115, 22, 0.14)",
    borderColor: "rgba(249, 115, 22, 0.35)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: "700",
  },
  body: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: COLORS.cardBorder,
    backgroundColor: COLORS.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  tabItemActive: { backgroundColor: "rgba(249, 115, 22, 0.18)" },
  tabText: { color: COLORS.textMuted, fontSize: 13.5, fontWeight: "600" },
  tabTextActive: { color: COLORS.primary, fontWeight: "700" },
});
