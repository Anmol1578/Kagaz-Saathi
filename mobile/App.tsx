import AsyncStorage from "@react-native-async-storage/async-storage";
import { ClerkProvider, useAuth, useUser } from "@clerk/expo";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  SafeAreaView,
  StyleSheet,
  View,
} from "react-native";
import { AuthModal } from "./src/components/AuthModal";
import { BillDetailModal } from "./src/components/BillDetailModal";
import { OnboardingAuthScreen } from "./src/components/OnboardingAuthScreen";
import { COLORS, MANROPE_FONTS_URL } from "./src/constants/theme";
import { HomeScreen } from "./src/screens/HomeScreen";
import { fetchRemoteBills, syncRemoteBills } from "./src/services/api";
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
import { tokenCache } from "./src/services/tokenCache";
import type { Bill, SortOption, SupportedLanguage } from "./src/types/bill";

WebBrowser.maybeCompleteAuthSession();

const CLERK_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? "";

interface ClerkBridgeState {
  isLoaded: boolean;
  userLabel: string | null;
  isSignedIn: boolean;
  getToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

function ClerkAuthConnector({
  onState,
}: {
  onState: (state: ClerkBridgeState) => void;
}) {
  const { isLoaded, isSignedIn, getToken, signOut } = useAuth();
  const { user } = useUser();

  useEffect(() => {
    const label = isSignedIn
      ? user?.firstName ||
        user?.primaryEmailAddress?.emailAddress?.split("@")[0] ||
        "Account"
      : null;

    onState({
      isLoaded: Boolean(isLoaded),
      userLabel: label,
      isSignedIn: Boolean(isSignedIn),
      getToken: async () => {
        try {
          return await getToken();
        } catch {
          return null;
        }
      },
      signOut: async () => {
        await signOut();
      },
    });
  }, [isLoaded, isSignedIn, user, getToken, signOut, onState]);

  return null;
}

function AppContent({ clerkEnabled }: { clerkEnabled: boolean }) {
  const [prefs, setPrefs] = useState<UserPreferences>(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem("@kagazsaathi/user_prefs_v1");
        if (raw) return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
      } catch {
        // Fallback to default
      }
    }
    return DEFAULT_PREFERENCES;
  });
  const [bills, setBills] = useState<Bill[]>(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem("@kagazsaathi/expense_bills_v2");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed as Bill[];
        }
      } catch {
        // Fallback to empty
      }
    }
    return [];
  });
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [startInEditMode, setStartInEditMode] = useState(false);

  const [pendingDuplicate, setPendingDuplicate] = useState<Bill | null>(null);
  const [undoItem, setUndoItem] = useState<Bill | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [enteredWorkspace, setEnteredWorkspace] = useState(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        return (
          window.localStorage.getItem("kagazsaathi_entered_workspace") === "1" ||
          window.localStorage.getItem("kagazsaathi_session_mode") === "account"
        );
      } catch {
        return false;
      }
    }
    return false;
  });
  const [bootReady, setBootReady] = useState(
    () => Platform.OS === "web" && typeof window !== "undefined",
  );
  const [isSyncingAccount, setIsSyncingAccount] = useState(false);
  const [authState, setAuthState] = useState<ClerkBridgeState>({
    isLoaded: !clerkEnabled,
    userLabel: null,
    isSignedIn: false,
    getToken: async () => null,
    signOut: async () => {},
  });
  const hasSyncedUserRef = useRef(false);
  const hasLoadedRemoteRef = useRef(false);
  const syncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [savedEntered, savedMode, loadedBills] = await Promise.all([
          AsyncStorage.getItem("kagazsaathi_entered_workspace"),
          AsyncStorage.getItem("kagazsaathi_session_mode"),
          loadBills(),
        ]);
        if (savedEntered === "1" || savedMode === "account") {
          setEnteredWorkspace(true);
        }
        setBills(loadedBills);
      } finally {
        setBootReady(true);
      }
    })();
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
      if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    };
  }, []);

  // On sign-in: load only the user's account bills from PostgreSQL (never merge Guest demo bills)
  useEffect(() => {
    if (!authState.isLoaded) return;
    if (!authState.isSignedIn) {
      hasSyncedUserRef.current = false;
      hasLoadedRemoteRef.current = false;
      void (async () => {
        const mode = await AsyncStorage.getItem("kagazsaathi_session_mode");
        if (mode === "account") {
          await saveBills([]);
          setBills([]);
          await AsyncStorage.setItem("kagazsaathi_session_mode", "guest");
        }
      })();
      return;
    }
    if (hasSyncedUserRef.current) return;
    hasSyncedUserRef.current = true;
    hasLoadedRemoteRef.current = false;

    void (async () => {
      setIsSyncingAccount(true);
      try {
        const previousMode = await AsyncStorage.getItem(
          "kagazsaathi_session_mode",
        );
        if (previousMode !== "account") {
          setBills([]);
        }
        const token = await authState.getToken();
        if (!token) return;
        const remoteBills = await fetchRemoteBills(token);
        await AsyncStorage.setItem("kagazsaathi_session_mode", "account");
        await saveBills(remoteBills);
        setBills(remoteBills);
        hasLoadedRemoteRef.current = true;
      } catch {
        // Do not enable remote sync if initial fetch failed (prevents overwriting account)
      } finally {
        setIsSyncingAccount(false);
      }
    })();
  }, [authState]);

  // While signed in (and only after initial remote load), debounce-sync bills to PUT /api/bills
  useEffect(() => {
    if (
      !authState.isSignedIn ||
      !hasLoadedRemoteRef.current ||
      isSyncingAccount
    ) {
      return;
    }

    if (syncDebounceRef.current) {
      clearTimeout(syncDebounceRef.current);
    }
    syncDebounceRef.current = setTimeout(() => {
      void (async () => {
        try {
          const token = await authState.getToken();
          if (!token) return;
          await syncRemoteBills(bills, token);
        } catch {
          // Non-blocking background sync
        }
      })();
    }, 800);

    return () => {
      if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    };
  }, [bills, authState]);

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

  async function handleSignOut() {
    if (syncDebounceRef.current) {
      clearTimeout(syncDebounceRef.current);
      syncDebounceRef.current = null;
    }
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    hasSyncedUserRef.current = false;
    hasLoadedRemoteRef.current = false;
    try {
      await authState.signOut();
    } finally {
      await AsyncStorage.setItem("kagazsaathi_session_mode", "guest");
      await AsyncStorage.removeItem("kagazsaathi_entered_workspace");
      await saveBills([]);
      setBills([]);
      setSelectedBill(null);
      setPendingDuplicate(null);
      setUndoItem(null);
      setEnteredWorkspace(false);
    }
  }

  // Automatically enter workspace once signed in
  useEffect(() => {
    if (authState.isSignedIn) {
      setEnteredWorkspace(true);
    }
  }, [authState.isSignedIn]);

  if (!enteredWorkspace && !authState.isSignedIn) {
    if (!bootReady || (clerkEnabled && !authState.isLoaded)) {
      return (
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          {clerkEnabled && <ClerkAuthConnector onState={setAuthState} />}
          <View style={styles.bootSplash}>
            <ActivityIndicator size="large" color={COLORS.accent} />
          </View>
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        {clerkEnabled && <ClerkAuthConnector onState={setAuthState} />}
        <OnboardingAuthScreen
          clerkEnabled={clerkEnabled}
          onContinueAsGuest={() => {
            setEnteredWorkspace(true);
            void AsyncStorage.setItem("kagazsaathi_entered_workspace", "1");
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      {clerkEnabled && <ClerkAuthConnector onState={setAuthState} />}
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
        userLabel={authState.userLabel}
        isSyncingAccount={isSyncingAccount}
        onOpenAuth={() => setShowAuthModal(true)}
        onSignOut={handleSignOut}
        onBackToOnboarding={() => {
          setEnteredWorkspace(false);
          void AsyncStorage.removeItem("kagazsaathi_entered_workspace");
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
      <AuthModal
        visible={showAuthModal}
        clerkEnabled={clerkEnabled}
        onClose={() => setShowAuthModal(false)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  if (!CLERK_PUBLISHABLE_KEY) {
    return <AppContent clerkEnabled={false} />;
  }

  return (
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      tokenCache={tokenCache}
    >
      <AppContent clerkEnabled={true} />
    </ClerkProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  bootSplash: {
    flex: 1,
    width: "100%",
    minHeight: "100%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
});
