import { Ionicons } from "@expo/vector-icons";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { AudioWaveform } from "../components/AudioWaveform";
import { BackgroundPattern } from "../components/BackgroundPattern";
import { FaqSection } from "../components/FaqSection";
import { ManualBillModal } from "../components/ManualBillModal";
import { PipelineView } from "../components/PipelineView";
import { RemindersView } from "../components/RemindersView";
import { API_BASE_URL } from "../config";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";
import {
  analyzeBillFile,
  analyzeBillText,
  analyzeSampleBill,
  askAboutBills,
  fetchBackendHealth,
  fetchExpenseSummary,
  getSpeakUrl,
  parseVoiceExpense,
  transcribeAudioFile,
} from "../services/api";
import { playSpeechFromUrl, stopSpeech } from "../services/audio";
import {
  computeCategoryBreakdown,
  estimateAvoidedFee,
  type PlaybackPace,
} from "../services/storage";
import {
  FILTER_CATEGORIES,
  LANGUAGE_OPTIONS,
  SAMPLE_CHIPS,
  type Bill,
  type BillCategory,
  type SampleId,
  type SortOption,
  type SupportedLanguage,
} from "../types/bill";

type SectionKey = "overview" | "ledger" | "reminders" | "pipeline" | "faq";

interface HomeScreenProps {
  bills: Bill[];
  selectedLanguage: SupportedLanguage;
  monthlyBudget: number;
  sortBy: SortOption;
  playbackPace: PlaybackPace;
  pendingDuplicate: Bill | null;
  undoItem: Bill | null;
  onSelectLanguage: (lang: SupportedLanguage) => void;
  onChangeBudget: (amount: number) => void;
  onChangeSort: (sort: SortOption) => void;
  onChangePace: (pace: PlaybackPace) => void;
  onAddBill: (bill: Bill) => Promise<void>;
  onConfirmDuplicate: () => Promise<void>;
  onDismissDuplicate: () => void;
  onDeleteBill: (id: string) => Promise<Bill[]>;
  onUndoDelete: () => Promise<void>;
  onTogglePaid: (id: string) => Promise<void>;
  onClearPaid: () => Promise<void>;
  onUpdateBill: (updated: Bill) => Promise<void>;
  onSelectBill: (bill: Bill) => void;
  onEditBill?: (bill: Bill) => void;
  userLabel?: string | null;
  isSyncingAccount?: boolean;
  onOpenAuth?: () => void;
  onSignOut?: () => Promise<void> | void;
  onBackToOnboarding?: () => void;
}

const LOADING_STEPS = [
  "1. Reading document (Vision OCR)",
  "2. Extracting amounts (Sarvam 105B)",
  "3. Preparing voice (Bulbul v4-Flash)",
];

const LEDGER_TEMPLATES: Array<{
  id: string;
  merchant: string;
  item: string;
  category: BillCategory;
  billType: string;
  amount: number;
  dueDate: string | null;
  latePenalty: string | null;
  hindiLine: string;
}> = [
  {
    id: "tpl-elec",
    merchant: "UP Electricity Board",
    item: "Electricity Bill",
    category: "Utility",
    billType: "Monthly Bill",
    amount: 4200,
    dueDate: "2027-01-05",
    latePenalty: "5% late surcharge",
    hindiLine:
      "UP Electricity Board ka bijli bill 4,200 rupaye hai. Aakhiri tarikh 5 January hai, nahi to 5% late surcharge lagega.",
  },
  {
    id: "tpl-wifi",
    merchant: "JioFiber Postpaid",
    item: "Home Broadband 150Mbps",
    category: "Utility",
    billType: "Subscription",
    amount: 999,
    dueDate: "2027-01-10",
    latePenalty: "₹100 late fee",
    hindiLine:
      "JioFiber ka broadband bill 999 rupaye hai. Aakhiri tarikh 10 January hai.",
  },
  {
    id: "tpl-groc",
    merchant: "BigBasket Daily",
    item: "Monthly Groceries",
    category: "Grocery",
    billType: "UPI Receipt",
    amount: 1250,
    dueDate: null,
    latePenalty: null,
    hindiLine:
      "BigBasket se monthly groceries ka total bill 1,250 rupaye hai.",
  },
  {
    id: "tpl-med",
    merchant: "Apollo Pharmacy",
    item: "Medicines & Supplements",
    category: "Medical",
    billType: "Store Bill",
    amount: 680,
    dueDate: null,
    latePenalty: null,
    hindiLine:
      "Apollo Pharmacy se medicines aur supplements ka total bill 680 rupaye hai.",
  },
];

function getCategoryIcon(
  category: BillCategory,
): keyof typeof Ionicons.glyphMap {
  switch (category) {
    case "Utility":
      return "flash-outline";
    case "Grocery":
      return "basket-outline";
    case "Medical":
      return "medkit-outline";
    case "Shopping":
      return "bag-outline";
    case "Rent":
      return "home-outline";
    default:
      return "document-text-outline";
  }
}

function formatShortDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function HomeScreen({
  bills,
  selectedLanguage,
  monthlyBudget,
  sortBy,
  playbackPace,
  pendingDuplicate,
  undoItem,
  onSelectLanguage,
  onChangeBudget,
  onChangeSort,
  onChangePace,
  onAddBill,
  onConfirmDuplicate,
  onDismissDuplicate,
  onDeleteBill,
  onUndoDelete,
  onTogglePaid,
  onClearPaid,
  onUpdateBill,
  onSelectBill,
  onEditBill,
  userLabel,
  isSyncingAccount,
  onOpenAuth,
  onSignOut,
  onBackToOnboarding,
}: HomeScreenProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const programmaticScrollRef = useRef(false);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [activeTab, setActiveTab] = useState<SectionKey>("overview");
  const [sectionOffsets, setSectionOffsets] = useState<
    Record<SectionKey, number>
  >({
    overview: 0,
    ledger: 0,
    reminders: 0,
    pipeline: 0,
    faq: 0,
  });
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const [backendOffline, setBackendOffline] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualPreset, setManualPreset] = useState<{
    category?: BillCategory;
    item?: string;
  } | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState(String(monthlyBudget));

  const [loadingStep, setLoadingStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<(() => Promise<void>) | null>(
    null,
  );

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState("");

  const [voiceState, setVoiceState] = useState<
    "idle" | "loading" | "playing"
  >("idle");
  const [playingBillId, setPlayingBillId] = useState<string | null>(null);
  const [summaryTranscript, setSummaryTranscript] = useState<string | null>(
    null,
  );
  const summaryVariantRef = useRef(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const [askQuery, setAskQuery] = useState("");
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askLoading, setAskLoading] = useState(false);
  const [isListeningAsk, setIsListeningAsk] = useState(false);
  const isListeningAskRef = useRef(false);
  const [transcribingAsk, setTranscribingAsk] = useState(false);
  const askRecognitionRef = useRef<{ stop: () => void } | null>(null);
  const askSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askFinalTranscriptRef = useRef<string>("");
  const [loadingSampleMonth, setLoadingSampleMonth] = useState(false);
  const [sampleLoadedMsg, setSampleLoadedMsg] = useState<string | null>(null);

  const [showVoicePanel, setShowVoicePanel] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const isListeningVoiceRef = useRef(false);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceSaving, setVoiceSaving] = useState(false);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestWebTranscriptRef = useRef<string>("");
  const voiceFinalTranscriptRef = useRef<string>("");
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<
    "All" | BillCategory
  >("All");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  async function verifyBackend() {
    try {
      await fetchBackendHealth();
      setBackendOffline(false);
    } catch {
      setBackendOffline(true);
    }
  }

  useEffect(() => {
    void verifyBackend();
  }, []);

  const activeLangOption =
    LANGUAGE_OPTIONS.find((item) => item.code === selectedLanguage) ??
    LANGUAGE_OPTIONS[0];

  const {
    totalAmount,
    paidAmount,
    pendingAmount,
    avoidedFees,
    hasPaid,
    upcomingCount,
  } = useMemo(() => {
    let total = 0;
    let paid = 0;
    let pending = 0;
    let saved = 0;
    let paidExists = false;
    let upcoming = 0;

    for (const bill of bills) {
      const amt = Number.isFinite(Number(bill.amount))
        ? Number(bill.amount)
        : 0;
      total += amt;
      if (bill.paid) {
        paidExists = true;
        paid += amt;
        saved += estimateAvoidedFee(bill);
      } else {
        pending += amt;
        if (bill.dueDate) upcoming += 1;
        if (bill.notificationId) {
          saved += estimateAvoidedFee(bill);
        }
      }
    }

    return {
      totalAmount: total,
      paidAmount: paid,
      pendingAmount: pending,
      avoidedFees: saved,
      hasPaid: paidExists,
      upcomingCount: upcoming,
    };
  }, [bills]);

  const budgetUsedPct =
    monthlyBudget > 0
      ? Math.min(100, Math.round((totalAmount / monthlyBudget) * 100))
      : 0;
  const budgetRemaining = Math.max(0, monthlyBudget - totalAmount);

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(bills),
    [bills],
  );

  const categorySubtotalMap = useMemo(() => {
    const m = new Map<BillCategory, number>();
    for (const item of categoryBreakdown) {
      m.set(item.category, item.total);
    }
    return m;
  }, [categoryBreakdown]);

  const upcomingDueBills = useMemo(
    () =>
      bills
        .filter((b) => !b.paid && Boolean(b.dueDate))
        .sort(
          (a, b) =>
            new Date(a.dueDate as string).getTime() -
            new Date(b.dueDate as string).getTime(),
        )
        .slice(0, 3),
    [bills],
  );

  const recentBills = useMemo(
    () =>
      [...bills]
        .sort(
          (a, b) =>
            new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime(),
        )
        .slice(0, 3),
    [bills],
  );

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = bills.filter((b) => {
      const catMatch =
        selectedCategory === "All" || b.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        b.item.toLowerCase().includes(q) ||
        b.merchant.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        (b.customCategory?.toLowerCase().includes(q) ?? false) ||
        (b.billType?.toLowerCase().includes(q) ?? false)
      );
    });

    return [...base].sort((a, b) => {
      if (sortBy === "highest") {
        return Number(b.amount) - Number(a.amount);
      }
      if (sortBy === "dueSoon") {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      }
      return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
    });
  }, [bills, searchQuery, selectedCategory, sortBy]);

  const filteredTotals = useMemo(() => {
    let sum = 0;
    let pending = 0;
    let paid = 0;
    for (const b of filteredBills) {
      const amt = Number.isFinite(Number(b.amount)) ? Number(b.amount) : 0;
      sum += amt;
      if (b.paid) paid += amt;
      else pending += amt;
    }
    return { sum, pending, paid };
  }, [filteredBills]);

  function scrollToSection(key: SectionKey) {
    setActiveTab(key);
    programmaticScrollRef.current = true;
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
    }
    programmaticTimerRef.current = setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 350);

    const y = sectionOffsets[key] ?? 0;
    scrollRef.current?.scrollTo({
      y: Math.max(0, y - 8),
      animated: isDesktop,
    });
  }

  function recordSectionLayout(key: SectionKey, y: number) {
    setSectionOffsets((prev) => ({ ...prev, [key]: y }));
  }

  function handleScroll(y: number) {
    if (programmaticScrollRef.current) return;
    const threshold = y + 180;
    if (sectionOffsets.faq > 0 && threshold >= sectionOffsets.faq) {
      setActiveTab("faq");
    } else if (
      sectionOffsets.pipeline > 0 &&
      threshold >= sectionOffsets.pipeline
    ) {
      setActiveTab("pipeline");
    } else if (
      sectionOffsets.reminders > 0 &&
      threshold >= sectionOffsets.reminders
    ) {
      setActiveTab("reminders");
    } else if (
      sectionOffsets.ledger > 0 &&
      threshold >= sectionOffsets.ledger
    ) {
      setActiveTab("ledger");
    } else {
      setActiveTab("overview");
    }
  }

  async function runAnalyzePipeline(task: () => Promise<Bill>) {
    setError(null);
    setLoadingStep(0);

    const timer1 = setTimeout(() => setLoadingStep(1), 650);
    const timer2 = setTimeout(() => setLoadingStep(2), 1400);

    try {
      const bill = await task();
      await onAddBill(bill);
      setSummaryTranscript(null);
      setShowPasteBox(false);
      setPastedText("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach KagazSaathi server. Check your connection.",
      );
    } finally {
      clearTimeout(timer1);
      clearTimeout(timer2);
      setLoadingStep(null);
    }
  }

  async function handleUploadDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ["image/*", "application/pdf"],
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const webFile = (asset as { file?: File }).file;
    const lowerName = (asset.name || "").toLowerCase();
    const inferredMime =
      asset.mimeType === "image/jpg"
        ? "image/jpeg"
        : asset.mimeType ||
          (lowerName.endsWith(".pdf")
            ? "application/pdf"
            : lowerName.endsWith(".png")
              ? "image/png"
              : lowerName.endsWith(".webp")
                ? "image/webp"
                : "image/jpeg");

    const action = () =>
      runAnalyzePipeline(() =>
        analyzeBillFile(
          asset.uri,
          asset.name,
          inferredMime,
          selectedLanguage,
          webFile,
        ),
      );
    setLastAction(() => action);
    await action();
  }

  async function handleTakePhoto() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setError("Camera permission is needed to capture a bill.");
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.85,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const webFile = (asset as { file?: File }).file;
    const photoMime =
      asset.mimeType === "image/jpg"
        ? "image/jpeg"
        : asset.mimeType || "image/jpeg";
    const photoName = asset.fileName || "bill-photo.jpg";

    const action = () =>
      runAnalyzePipeline(() =>
        analyzeBillFile(
          asset.uri,
          photoName,
          photoMime,
          selectedLanguage,
          webFile,
        ),
      );
    setLastAction(() => action);
    await action();
  }

  async function handleAnalyzePastedText() {
    if (!pastedText.trim()) {
      setError("Paste a bill SMS, email, or notice text first.");
      return;
    }
    const text = pastedText.trim();
    const action = () =>
      runAnalyzePipeline(() => analyzeBillText(text, selectedLanguage));
    setLastAction(() => action);
    await action();
  }

  async function handleSampleBill(sampleId: SampleId) {
    const action = () =>
      runAnalyzePipeline(() => analyzeSampleBill(sampleId, selectedLanguage));
    setLastAction(() => action);
    await action();
  }

  async function handleLoadSampleMonth() {
    if (loadingSampleMonth) return;
    setLoadingSampleMonth(true);
    try {
      const sampleIds = ["tpl-elec", "tpl-groc", "tpl-med"];
      for (const sid of sampleIds) {
        const tpl = LEDGER_TEMPLATES.find((t) => t.id === sid);
        if (!tpl) continue;
        const already = bills.some(
          (b) => b.merchant === tpl.merchant && b.amount === tpl.amount,
        );
        if (already) continue;
        await onAddBill({
          id: `${tpl.id}-${Date.now().toString().slice(-4)}`,
          merchant: tpl.merchant,
          item: tpl.item,
          category: tpl.category,
          billType: tpl.billType,
          amount: tpl.amount,
          previousArrears: tpl.id === "tpl-elec" ? 1200 : null,
          currentCharges: tpl.id === "tpl-elec" ? 3000 : tpl.amount,
          dueDate: tpl.dueDate,
          latePenalty: tpl.latePenalty,
          hindiLine: tpl.hindiLine,
          targetLanguage: selectedLanguage,
          pipelineMode: "fallback",
          addedAt: new Date().toISOString(),
        });
      }
      setSummaryTranscript(null);
      setSampleLoadedMsg(
        "✓ 3 sample bills loaded (₹6,130) — tap Listen in Hindi below!",
      );
      setTimeout(() => setSampleLoadedMsg(null), 4000);
    } finally {
      setLoadingSampleMonth(false);
    }
  }

  async function handleAskBills(overrideQuestion?: string) {
    const q = (overrideQuestion ?? askQuery).trim();
    if (!q || askLoading) return;
    setAskLoading(true);
    setVoiceError(null);
    try {
      const res = await askAboutBills(q, bills, selectedLanguage);
      setAskAnswer(res.answer);
      const url = getSpeakUrl(
        res.answer,
        selectedLanguage,
        activeLangOption.speaker,
        playbackPace,
      );
      setVoiceState("playing");
      await playSpeechFromUrl(url, () => setVoiceState("idle"));
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : "Could not answer right now.",
      );
    } finally {
      setAskLoading(false);
    }
  }

  function formatWebMicError(code: string): string {
    const norm = (code || "unknown").trim();
    const lower = norm.toLowerCase();
    if (
      lower === "not-allowed" ||
      lower === "service-not-allowed" ||
      lower === "notallowederror" ||
      lower === "permissiondeniederror"
    ) {
      return `Mic blocked in browser. Tap the lock/sliders icon in the address bar -> Permissions -> Microphone -> Allow, then tap again. (${norm})`;
    }
    if (
      lower === "audio-capture" ||
      lower === "notfounderror" ||
      lower === "devicesnotfounderror"
    ) {
      return `No microphone detected on this device. (${norm})`;
    }
    if (lower === "no-speech") {
      return `Didn't catch that. Tap to speak again. (${norm})`;
    }
    return `Could not hear clearly. Try again or type below. (${norm})`;
  }

  function logBrowserMicPermissionState(context: string, errCode: string) {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) {
      console.warn(`[VOICE:${context}] Speech error:`, errCode);
      return;
    }
    void navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        console.warn(
          `[VOICE:${context}] Speech error: ${errCode}, permission=${status.state}`,
        );
      })
      .catch(() => {
        console.warn(`[VOICE:${context}] Speech error:`, errCode);
      });
  }

  async function stopAskVoice(autoSubmit = true) {
    if (askSilenceTimerRef.current) {
      clearTimeout(askSilenceTimerRef.current);
      askSilenceTimerRef.current = null;
    }

    if (Platform.OS !== "web") {
      if (!isListeningAskRef.current) return;
      isListeningAskRef.current = false;
      setIsListeningAsk(false);
      setTranscribingAsk(true);
      try {
        await audioRecorder.stop();
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
        const recordedUri = audioRecorder.uri ?? audioRecorder.getStatus().url;
        if (!recordedUri) {
          setVoiceError(
            "No audio was recorded. Please speak for at least 1 second and try again.",
          );
          return;
        }
        const text = await transcribeAudioFile(recordedUri, selectedLanguage);
        if (text) {
          setAskQuery(text);
          if (autoSubmit) {
            void handleAskBills(text);
          }
        } else {
          setVoiceError("Could not hear question clearly. Please try again.");
        }
      } catch (err) {
        setVoiceError(
          err instanceof Error
            ? err.message
            : "Could not transcribe question.",
        );
      } finally {
        setTranscribingAsk(false);
      }
      return;
    }

    try {
      askRecognitionRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    askRecognitionRef.current = null;
    setIsListeningAsk(false);
  }

  async function startAskVoice() {
    setVoiceError(null);
    if (isListeningVoice) {
      await stopVoiceListening();
    }

    if (Platform.OS !== "web" || typeof window === "undefined") {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setVoiceError(
            "Microphone permission denied. Allow mic access or type your question.",
          );
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
        isListeningAskRef.current = true;
        setIsListeningAsk(true);
        if (askSilenceTimerRef.current) clearTimeout(askSilenceTimerRef.current);
        askSilenceTimerRef.current = setTimeout(() => {
          void stopAskVoice(true);
        }, 9000);
      } catch (err) {
        isListeningAskRef.current = false;
        setIsListeningAsk(false);
        setVoiceError(
          err instanceof Error ? err.message : "Could not start microphone.",
        );
      }
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceError("Voice input isn't supported in this browser — type your question.");
      return;
    }

    if (askRecognitionRef.current) {
      try {
        (askRecognitionRef.current as { abort?: () => void; stop: () => void }).abort?.();
        askRecognitionRef.current.stop();
      } catch {
        // Ignore cleanup error
      }
      askRecognitionRef.current = null;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = selectedLanguage || "en-IN";
      recognition.continuous = false;
      recognition.interimResults = true;
      let latestTranscript = "";

      const scheduleAutoSubmit = (ms: number) => {
        if (askSilenceTimerRef.current) clearTimeout(askSilenceTimerRef.current);
        askSilenceTimerRef.current = setTimeout(() => {
          void stopAskVoice(false);
          if (latestTranscript.trim()) {
            void handleAskBills(latestTranscript.trim());
          }
        }, ms);
      };

      recognition.onstart = () => {
        askFinalTranscriptRef.current = "";
      };

      recognition.onresult = (event) => {
        let interim = "";
        const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;
        for (let i = startIdx; i < event.results.length; i += 1) {
          const res = event.results[i];
          const piece = res[0]?.transcript?.trim();
          if (!piece) continue;
          if (res.isFinal) {
            const cur = askFinalTranscriptRef.current;
            if (!cur.toLowerCase().endsWith(piece.toLowerCase())) {
              askFinalTranscriptRef.current = cur ? `${cur} ${piece}` : piece;
            }
          } else {
            interim = interim ? `${interim} ${piece}` : piece;
          }
        }
        const combined = [askFinalTranscriptRef.current, interim]
          .filter(Boolean)
          .join(" ")
          .trim();
        latestTranscript = combined;
        setAskQuery(combined);
        scheduleAutoSubmit(2000);
      };
      recognition.onerror = (event) => {
        if (event.error === "aborted") return;
        logBrowserMicPermissionState("ASK", event.error);
        askFinalTranscriptRef.current = "";
        void stopAskVoice(false);
        setVoiceError(formatWebMicError(event.error));
      };
      recognition.onend = () => {
        if (askSilenceTimerRef.current) {
          clearTimeout(askSilenceTimerRef.current);
          askSilenceTimerRef.current = null;
        }
        askFinalTranscriptRef.current = "";
        setIsListeningAsk(false);
        askRecognitionRef.current = null;
      };

      askRecognitionRef.current = recognition;
      setIsListeningAsk(true);
      recognition.start();
      scheduleAutoSubmit(8000);
    } catch (err) {
      const code = err instanceof Error ? err.name || err.message : "start-failed";
      logBrowserMicPermissionState("ASK", code);
      void stopAskVoice(false);
      setVoiceError(formatWebMicError(code));
    }
  }

  async function stopVoiceListening() {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }

    if (Platform.OS !== "web") {
      if (!isListeningVoiceRef.current) return;
      isListeningVoiceRef.current = false;
      setIsListeningVoice(false);
      setTranscribingVoice(true);
      try {
        await audioRecorder.stop();
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
        const recordedUri = audioRecorder.uri ?? audioRecorder.getStatus().url;
        if (!recordedUri) {
          setVoiceStatusMsg(
            "No audio was recorded. Please speak for at least 1 second and try again.",
          );
          return;
        }
        const text = await transcribeAudioFile(recordedUri, selectedLanguage);
        if (text) {
          setVoiceTranscript(text);
          void handleAddVoiceExpense(text);
        } else {
          setVoiceStatusMsg(
            "Could not hear speech clearly. Try again or type below.",
          );
        }
      } catch (err) {
        setVoiceStatusMsg(
          err instanceof Error
            ? err.message
            : "Could not transcribe audio. Try again or type below.",
        );
      } finally {
        setTranscribingVoice(false);
      }
      return;
    }

    const hadActiveRecognition = Boolean(recognitionRef.current);
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop error
    }
    recognitionRef.current = null;
    isListeningVoiceRef.current = false;
    setIsListeningVoice(false);
    const spoken = latestWebTranscriptRef.current.trim();
    if (spoken) {
      latestWebTranscriptRef.current = "";
      void handleAddVoiceExpense(spoken);
    } else if (hadActiveRecognition) {
      setVoiceStatusMsg(
        "No speech heard. Tap Start to speak again or type below.",
      );
    }
  }

  async function startVoiceListening() {
    setVoiceStatusMsg(null);
    setError(null);
    if (Platform.OS !== "web" || typeof window === "undefined") {
      try {
        if (audioRecorder.isRecording) {
          await audioRecorder.stop().catch(() => {});
        }
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setVoiceStatusMsg(
            "Microphone permission denied. Allow mic access in Settings or type below.",
          );
          return;
        }
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
        isListeningVoiceRef.current = true;
        setIsListeningVoice(true);
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          void stopVoiceListening();
        }, 6500);
      } catch (err) {
        isListeningVoiceRef.current = false;
        setIsListeningVoice(false);
        setVoiceStatusMsg(
          err instanceof Error
            ? err.message
            : "Could not start microphone. You can type below.",
        );
      }
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort?: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onstart: (() => void) | null;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((ev: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort?: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceStatusMsg(
        "Live mic isn't supported in this browser — type your expense below and tap Add to ledger.",
      );
      return;
    }

    // Abort any leftover recognition instance from before a refresh or previous tap
    if (recognitionRef.current) {
      try {
        (recognitionRef.current as { abort?: () => void; stop: () => void }).abort?.();
        recognitionRef.current.stop();
      } catch {
        // Ignore cleanup error
      }
      recognitionRef.current = null;
    }
    if (askRecognitionRef.current) {
      try {
        askRecognitionRef.current.stop();
      } catch {
        // Ignore
      }
      askRecognitionRef.current = null;
      isListeningAskRef.current = false;
      setIsListeningAsk(false);
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = selectedLanguage || "en-IN";
      recognition.continuous = false;
      recognition.interimResults = true;

      const scheduleAutoStop = (ms: number) => {
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          void stopVoiceListening();
        }, ms);
      };

      recognition.onstart = () => {
        voiceFinalTranscriptRef.current = "";
      };

      recognition.onresult = (event) => {
        let interim = "";
        const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;
        for (let i = startIdx; i < event.results.length; i += 1) {
          const res = event.results[i];
          const piece = res[0]?.transcript?.trim();
          if (!piece) continue;
          if (res.isFinal) {
            const cur = voiceFinalTranscriptRef.current;
            if (!cur.toLowerCase().endsWith(piece.toLowerCase())) {
              voiceFinalTranscriptRef.current = cur ? `${cur} ${piece}` : piece;
            }
          } else {
            interim = interim ? `${interim} ${piece}` : piece;
          }
        }
        const combined = [voiceFinalTranscriptRef.current, interim]
          .filter(Boolean)
          .join(" ")
          .trim();
        if (combined) {
          latestWebTranscriptRef.current = combined;
          setVoiceTranscript(combined);
        }
        // Auto-stop shortly after the user finishes speaking
        scheduleAutoStop(1500);
      };
      recognition.onerror = (event) => {
        if (event.error === "aborted") return;
        logBrowserMicPermissionState("EXPENSE", event.error);
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        voiceFinalTranscriptRef.current = "";
        latestWebTranscriptRef.current = "";
        recognitionRef.current = null;
        isListeningVoiceRef.current = false;
        setIsListeningVoice(false);
        setVoiceStatusMsg(formatWebMicError(event.error));
      };
      recognition.onend = () => {
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        voiceFinalTranscriptRef.current = "";
        isListeningVoiceRef.current = false;
        setIsListeningVoice(false);
        recognitionRef.current = null;
        const spoken = latestWebTranscriptRef.current.trim();
        if (spoken) {
          latestWebTranscriptRef.current = "";
          void handleAddVoiceExpense(spoken);
        }
      };
      latestWebTranscriptRef.current = "";
      recognitionRef.current = recognition;
      isListeningVoiceRef.current = true;
      setIsListeningVoice(true);
      recognition.start();
      // Give up to 8s to start speaking
      scheduleAutoStop(8000);
    } catch (err) {
      const code = err instanceof Error ? err.name || err.message : "start-failed";
      logBrowserMicPermissionState("EXPENSE", code);
      latestWebTranscriptRef.current = "";
      recognitionRef.current = null;
      isListeningVoiceRef.current = false;
      setIsListeningVoice(false);
      setVoiceStatusMsg(formatWebMicError(code));
    }
  }

  async function handleAddVoiceExpense(overrideTranscript?: string) {
    const clean = (overrideTranscript ?? voiceTranscript).trim();
    if (!clean || voiceSaving) return;
    if (Platform.OS === "web" && recognitionRef.current) {
      latestWebTranscriptRef.current = "";
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
      isListeningVoiceRef.current = false;
      setIsListeningVoice(false);
    }
    setVoiceSaving(true);
    setVoiceStatusMsg(null);
    setError(null);
    try {
      const result = await parseVoiceExpense(clean, selectedLanguage);
      if (result.bills.length === 0) {
        setVoiceStatusMsg(result.spokenConfirmation);
        return;
      }
      for (const bill of result.bills) {
        await onAddBill(bill);
      }
      setSummaryTranscript(null);
      setVoiceStatusMsg(result.spokenConfirmation);
      setVoiceTranscript("");
      setShowVoicePanel(false);

      // Speak crisp confirmation via Bulbul v4-Flash
      try {
        const url = getSpeakUrl(
          result.spokenConfirmation,
          selectedLanguage,
          activeLangOption.speaker,
          playbackPace,
        );
        setVoiceState("playing");
        await playSpeechFromUrl(url, () => setVoiceState("idle"));
      } catch {
        setVoiceState("idle");
      }
    } catch (err) {
      setVoiceStatusMsg(
        err instanceof Error ? err.message : "Could not add spoken expense.",
      );
    } finally {
      setVoiceSaving(false);
    }
  }

  function handleExportCsv() {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const escapeCsv = (val: string | number | null | undefined) => {
      const str = String(val ?? "");
      return `"${str.replace(/"/g, '""')}"`;
    };
    const header = [
      "Item",
      "Merchant",
      "Category",
      "Amount (INR)",
      "Due Date",
      "Late Penalty",
      "Status",
    ].join(",");
    const rows = bills.map((b) =>
      [
        escapeCsv(b.item),
        escapeCsv(b.merchant),
        escapeCsv(b.customCategory || b.category),
        b.amount,
        escapeCsv(b.dueDate ?? ""),
        escapeCsv(b.latePenalty ?? ""),
        escapeCsv(b.paid ? "Paid" : "Pending"),
      ].join(","),
    );
    const csvContent = [header, ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "kagazsaathi-expenses.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleSpeakTotal() {
    setVoiceError(null);
    setPlayingBillId(null);

    if (voiceState === "playing") {
      await stopSpeech();
      setVoiceState("idle");
      return;
    }

    setVoiceState("loading");
    try {
      const unpaidBills = bills.filter((b) => !b.paid);
      let spokenText: string;

      if (bills.length > 0 && unpaidBills.length === 0) {
        const idx = summaryVariantRef.current;
        summaryVariantRef.current += 1;
        const paidTotalText = paidAmount.toLocaleString("en-IN");
        const allPaidLines = [
          `Shabash! Aapke sabhi ${bills.length} bills paid ho chuke hain, abhi koi pending bill baki nahi hai.`,
          `Bilkul clear! Sabhi ${bills.length} bills time par settle ho gaye hain — ab zero rupees pending hai.`,
          `Bahut badhiya! Aapne ${paidTotalText} rupees ke sabhi ${bills.length} bills clear kar diye hain.`,
          `Tension free! Is waqt ek bhi unpaid bill nahi hai, sabhi ${bills.length} bills paid hain.`,
          `Great job! Aapka pending balance zero rupees hai aur saare ${bills.length} bills complete ho chuke hain.`,
          `Wah! Saara hisaab clear hai — ${bills.length} bills mein se ab koi bhi payment baki nahi hai.`,
          `Sukoon ki baat hai, aapke sabhi ${bills.length} bills paid hain aur late fee ka koi khatra nahi.`,
          `Sab kuch sorted hai! ${paidTotalText} rupees ke sabhi bills chuka diye gaye hain.`,
          `Aaj ka update: zero pending bills! Aapke saare ${bills.length} bills already paid hain.`,
          `Smart money move! Sabhi ${bills.length} bills time se pehle clear hain, ab aaram karein.`,
          `Clean slate! Abhi aapke khate mein koi bhi pending bill nahi dikh raha.`,
          `Perfect! ${bills.length} bills ka poora ${paidTotalText} rupees payment done hai, zero baki hai.`,
          `Kamaal hai! Saare bills paid list mein aa gaye hain, abhi koi due payment nahi hai.`,
          `Aapka ledger bilkul halka hai — sabhi ${bills.length} bills clear hain aur pending zero rupees hai.`,
          `Good news! Koi pending due nahi bacha, aapne sabhi ${bills.length} bills settle kar liye hain.`,
          `Shandaar! Time par payment ke saath aapne apna poora ${bills.length} bills ka target clear kar liya.`,
          `Abhi koi tension nahi — ${paidTotalText} rupees ke sabhi bills paid hain aur due list khali hai.`,
          `Sabhi ${bills.length} bills par green tick lag chuka hai, abhi zero rupees payable hai.`,
          `Badhai ho! Aapne bina kisi pending due ke apna saara bill hisaab clear kar liya hai.`,
          `Zero pending! Saare ${bills.length} bills paid ho gaye hain, naya bill aane par yahan add karein.`,
          `Ekdam tidy hisaab! ${bills.length} bills complete hain aur abhi kuch bhi pay karna baki nahi hai.`,
          `Relax karein — aapke sabhi ${bills.length} bills clear ho chuke hain, pending amount zero rupees hai.`,
        ];
        spokenText = allPaidLines[idx % allPaidLines.length];
      } else {
        const nextVariant = summaryVariantRef.current;
        summaryVariantRef.current += 1;
        const summary = await fetchExpenseSummary(
          unpaidBills,
          selectedLanguage,
          {
            variantIndex: nextVariant,
            previousSummary: summaryTranscript ?? undefined,
          },
        );
        spokenText = summary.summaryText;
      }

      setSummaryTranscript(spokenText);

      const url = getSpeakUrl(
        spokenText,
        selectedLanguage,
        activeLangOption.speaker,
        playbackPace,
      );
      await playSpeechFromUrl(url, () => setVoiceState("idle"));
      setVoiceState("playing");
    } catch (err) {
      setVoiceState("idle");
      setVoiceError(
        err instanceof Error ? err.message : "Could not play spoken summary.",
      );
    }
  }

  async function handlePlaySingleBill(bill: Bill) {
    setVoiceError(null);
    if (playingBillId === bill.id) {
      await stopSpeech();
      setPlayingBillId(null);
      return;
    }

    setVoiceState("idle");
    const lang = bill.targetLanguage || selectedLanguage;
    const opt =
      LANGUAGE_OPTIONS.find((item) => item.code === lang) ??
      LANGUAGE_OPTIONS[0];

    setPlayingBillId(bill.id);
    try {
      const url = getSpeakUrl(bill.hindiLine, lang, opt.speaker, playbackPace);
      await playSpeechFromUrl(url, () => setPlayingBillId(null));
    } catch {
      setPlayingBillId(null);
    }
  }

  async function handleDelete(id: string) {
    if (playingBillId === id) {
      await stopSpeech();
      setPlayingBillId(null);
    }
    const updatedBills = await onDeleteBill(id);
    if (summaryTranscript !== null) {
      try {
        const refreshed = await fetchExpenseSummary(
          updatedBills.filter((b) => !b.paid),
          selectedLanguage,
        );
        setSummaryTranscript(refreshed.summaryText);
      } catch {
        setSummaryTranscript(null);
      }
    }
  }

  async function handleCopyReport() {
    if (Platform.OS !== "web" || typeof navigator === "undefined") return;
    const lines = [
      `KagazSaathi Expense Summary (${bills.length} bills) — Total: ₹${totalAmount.toLocaleString("en-IN")}`,
      ...bills.map(
        (b) =>
          `- ${b.item} (${b.merchant}) [${b.customCategory || b.category}]: ₹${b.amount.toLocaleString("en-IN")}${b.dueDate ? ` | Due ${b.dueDate}` : ""}${b.paid ? " [PAID]" : ""}`,
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2200);
    } catch {
      // Ignore clipboard errors
    }
  }

  function saveBudgetGoal() {
    const parsed = Number(budgetDraft.replace(/[^\d]/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) {
      onChangeBudget(parsed);
    }
    setEditingBudget(false);
  }

  const isBusy = loadingStep !== null;

  return (
    <View
      style={[
        styles.root,
        isDesktop && Platform.OS === "web" && styles.rootWebFullHeight,
      ]}
    >
      {/* Compact Sticky Top Header (60px) */}
      <View
        style={[
          styles.stickyHeaderShell,
          !isDesktop && styles.stickyHeaderShellMobile,
        ]}
      >
        <View
          style={[
            styles.topBar,
            isDesktop ? styles.topBarDesktop : styles.topBarMobile,
          ]}
        >
          <View style={[styles.brandWrap, !isDesktop && styles.brandWrapMobile]}>
            {onBackToOnboarding && !userLabel && (
              <Pressable
                onPress={onBackToOnboarding}
                accessibilityLabel="Back to onboarding page"
                style={({ pressed }) => [
                  styles.backOnboardingBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Ionicons name="arrow-back" size={20} color={COLORS.accent} />
              </Pressable>
            )}
            <Image
              source={require("../../assets/kagazsaathi-logo.png")}
              style={[
                styles.brandLogo,
                !isDesktop && styles.brandLogoMobile,
              ]}
              resizeMode="contain"
              accessibilityLabel="KagazSaathi — आपका AI कागज़ साथी"
            />
            {isDesktop && (
              <View style={styles.badgePill}>
                <Text style={styles.badgeText}>Sarvam AI</Text>
              </View>
            )}
          </View>

          {isDesktop && (
            <View style={styles.headerNavTabs}>
              {(
                [
                  { key: "overview", label: "Home" },
                  { key: "ledger", label: `Ledger (${bills.length})` },
                  { key: "reminders", label: `Reminders (${upcomingCount})` },
                  { key: "pipeline", label: "AI Pipeline" },
                  { key: "faq", label: "FAQ" },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => scrollToSection(tab.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.headerNavTab,
                      active && styles.headerNavTabActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.headerNavTabText,
                        active && styles.headerNavTabTextActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={styles.headerRightGroup}>
            <View style={styles.langDropdownWrap}>
              <Pressable
                disabled={isBusy}
                onPress={() => setLangMenuOpen((prev) => !prev)}
                accessibilityLabel="Select language"
                style={styles.langDropdownPill}
              >
                <Text style={styles.langDropdownText}>
                  {activeLangOption.label} ▾
                </Text>
              </Pressable>

              {langMenuOpen && (
                <View style={styles.langMenu}>
                  {LANGUAGE_OPTIONS.map((option) => {
                    const active = option.code === selectedLanguage;
                    return (
                      <Pressable
                        key={option.code}
                        onPress={() => {
                          onSelectLanguage(option.code);
                          setLangMenuOpen(false);
                        }}
                        style={[
                          styles.langMenuItem,
                          active && styles.langMenuItemActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.langMenuItemText,
                            active && styles.langMenuItemTextActive,
                          ]}
                        >
                          {option.label}
                        </Text>
                        {active && (
                          <Ionicons
                            name="checkmark"
                            size={14}
                            color={COLORS.accent}
                          />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {userLabel ? (
              <View style={styles.accountPill}>
                <View style={styles.accountDot} />
                <Text style={styles.accountName} numberOfLines={1}>
                  {isSyncingAccount ? "Syncing…" : userLabel}
                </Text>
                {onSignOut && (
                  <Pressable
                    onPress={() => void onSignOut()}
                    accessibilityLabel="Sign out"
                    style={styles.signOutBtn}
                  >
                    <Text style={styles.signOutText}>Sign out</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              onOpenAuth && (
                <Pressable
                  onPress={onOpenAuth}
                  accessibilityLabel="Sign in to sync bills"
                  style={styles.signInPill}
                >
                  <Ionicons
                    name="person-outline"
                    size={13}
                    color={COLORS.accent}
                  />
                  <Text style={styles.signInText}>Sign in</Text>
                </Pressable>
              )
            )}
          </View>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={styles.canvas}
        onScroll={(e) => handleScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={100}
        showsVerticalScrollIndicator={false}
      >
        <BackgroundPattern />
        <View
          style={[
            styles.contentColumn,
            isDesktop && styles.contentColumnDesktop,
          ]}
        >
        {/* PAGE 1: OVERVIEW */}
        <View
          style={styles.pageBand}
          onLayout={(e) =>
            recordSectionLayout("overview", e.nativeEvent.layout.y)
          }
        >
        {/* Smart Unreachable Backend Banner */}
        {backendOffline && (
          <View style={styles.offlineBanner}>
            <View style={styles.offlineTextWrap}>
              <Text style={styles.offlineTitle}>
                Waking up server — please try again in a few seconds
              </Text>
              <Text style={styles.offlineSub}>
                Our server may be starting up from sleep. Tap Retry in a moment.
              </Text>
            </View>
            <Pressable
              onPress={() => void verifyBackend()}
              style={styles.offlineRetryBtn}
            >
              <Text style={styles.offlineRetryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* Duplicate Bill Confirmation Banner */}
        {pendingDuplicate && (
          <View style={styles.duplicateBanner}>
            <Text style={styles.duplicateText}>
              Looks like this {pendingDuplicate.merchant} ₹
              {pendingDuplicate.amount.toLocaleString("en-IN")} bill is already
              saved. Add anyway?
            </Text>
            <View style={styles.duplicateActions}>
              <Pressable
                onPress={() => void onConfirmDuplicate()}
                style={styles.duplicateAddBtn}
              >
                <Text style={styles.duplicateAddText}>Add anyway</Text>
              </Pressable>
              <Pressable
                onPress={onDismissDuplicate}
                style={styles.duplicateDismissBtn}
              >
                <Text style={styles.duplicateDismissText}>Dismiss</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Centered Impactful Header */}
        <View
          style={[
            styles.dashboardHeader,
            !isDesktop && styles.dashboardHeaderMobile,
          ]}
        >
          <Text
            style={[
              styles.dashboardTitle,
              isDesktop && styles.dashboardTitleDesktop,
            ]}
          >
            Know where{" "}
            <Text style={styles.dashboardTitleAccent}>every rupee</Text> goes.
          </Text>
          <Text
            style={[
              styles.dashboardSubtitle,
              isDesktop && styles.dashboardSubtitleDesktop,
            ]}
          >
            Every bill, notice, and expense — explained in your language with
            timely reminders.
          </Text>
          {!userLabel && bills.length === 0 && (
            <Pressable
              disabled={loadingSampleMonth}
              onPress={() => void handleLoadSampleMonth()}
              style={({ pressed }) => [
                styles.loadSampleMonthBtn,
                pressed && styles.pressedOpacity,
              ]}
            >
              {loadingSampleMonth ? (
                <ActivityIndicator size="small" color={COLORS.accentInk} />
              ) : (
                <Ionicons
                  name="sparkles"
                  size={16}
                  color={COLORS.accentInk}
                />
              )}
              <Text style={styles.loadSampleMonthText}>
                {loadingSampleMonth
                  ? "Loading 3 sample bills..."
                  : "Load sample month (3 bills)"}
              </Text>
              {!loadingSampleMonth && (
                <Ionicons
                  name="arrow-forward"
                  size={15}
                  color={COLORS.accentInk}
                />
              )}
            </Pressable>
          )}
          {sampleLoadedMsg && (
            <View style={styles.sampleLoadedBadge}>
              <Ionicons
                name="checkmark-circle"
                size={15}
                color={COLORS.sage}
              />
              <Text style={styles.sampleLoadedText}>{sampleLoadedMsg}</Text>
            </View>
          )}
        </View>

        {/* 4-Card KPI Summary Strip (compact 1-row on mobile, 4-col on desktop) */}
        <View
          style={[
            styles.kpiGrid,
            isDesktop ? styles.kpiGridDesktop : styles.kpiGridMobile,
          ]}
        >
          <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
            <Text
              style={[styles.kpiLabel, !isDesktop && styles.kpiLabelMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              Total Spent
            </Text>
            <Text
              style={[styles.kpiValue, !isDesktop && styles.kpiValueMobile]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              ₹{totalAmount.toLocaleString("en-IN")}
            </Text>
            <Text
              style={[styles.kpiMeta, !isDesktop && styles.kpiMetaMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {bills.length} {bills.length === 1 ? "bill" : "bills"}
              {isDesktop ? " tracked" : ""}
            </Text>
          </View>

          <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
            <Text
              style={[styles.kpiLabel, !isDesktop && styles.kpiLabelMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              Pending Due
            </Text>
            <Text
              style={[styles.kpiValue, !isDesktop && styles.kpiValueMobile]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              ₹{pendingAmount.toLocaleString("en-IN")}
            </Text>
            <Text
              style={[styles.kpiMeta, !isDesktop && styles.kpiMetaMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {upcomingCount} {isDesktop ? "with due dates" : "due"}
            </Text>
          </View>

          <View
            style={[
              styles.kpiCard,
              !isDesktop && styles.kpiCardMobile,
              avoidedFees > 0 && styles.kpiCardSaved,
            ]}
          >
            <Text
              style={[styles.kpiLabel, !isDesktop && styles.kpiLabelMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {isDesktop ? "Late Fees Avoided" : "Fees Avoided"}
            </Text>
            <Text
              style={[
                styles.kpiValue,
                styles.kpiValueSage,
                !isDesktop && styles.kpiValueMobile,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              ₹{avoidedFees.toLocaleString("en-IN")}
            </Text>
            <Text
              style={[styles.kpiMeta, !isDesktop && styles.kpiMetaMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {isDesktop
                ? avoidedFees > 0
                  ? "Paid before due date"
                  : "Save More Money"
                : avoidedFees > 0
                  ? "Saved"
                  : "On track"}
            </Text>
          </View>

          <View style={[styles.kpiCard, !isDesktop && styles.kpiCardMobile]}>
            <Text
              style={[styles.kpiLabel, !isDesktop && styles.kpiLabelMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {isDesktop ? "Budget Remaining" : "Budget Left"}
            </Text>
            <Text
              style={[styles.kpiValue, !isDesktop && styles.kpiValueMobile]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              ₹{budgetRemaining.toLocaleString("en-IN")}
            </Text>
            <Text
              style={[styles.kpiMeta, !isDesktop && styles.kpiMetaMobile]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {isDesktop
                ? `${budgetUsedPct}% of ₹${monthlyBudget.toLocaleString("en-IN")}`
                : `${budgetUsedPct}% used`}
            </Text>
          </View>
        </View>

        {/* Unified Single Workspace Card (2x2 with hairline dividers) */}
        <View style={styles.unifiedCard}>
          <View style={[styles.unifiedRow, isDesktop && styles.unifiedRowDesktop]}>
            {/* Top-Left: Calm Bill Composer */}
            <View
              style={[
                styles.unifiedCell,
                isDesktop
                  ? [styles.unifiedCellDesktop, styles.unifiedCellLeftBorder]
                  : [styles.unifiedCellMobile, styles.unifiedCellBottomBorder],
              ]}
            >
            <View style={styles.composerHead}>
              <Text style={styles.composerTitle}>Add or scan a bill</Text>
              <Text style={styles.composerSubtitle}>
                Upload a photo or PDF, type details manually, or paste any SMS
                notice to understand it instantly.
              </Text>
            </View>

            <Pressable
              disabled={isBusy}
              onPress={() => void handleUploadDocument()}
              style={({ pressed }) => [
                styles.primaryBtnFull,
                pressed && styles.pressedOpacity,
                isBusy && styles.disabledBtn,
              ]}
            >
              <Ionicons
                name="document-text-outline"
                size={17}
                color={COLORS.accentInk}
              />
              <Text style={styles.primaryBtnText}>Upload bill / PDF</Text>
            </Pressable>

            <View style={styles.secondaryActionRow}>
              <Pressable
                disabled={isBusy}
                onPress={() => void handleTakePhoto()}
                style={({ pressed }) => [
                  styles.subtleActionBtn,
                  pressed && styles.pressedOpacity,
                  isBusy && styles.disabledBtn,
                ]}
              >
                <Ionicons name="camera-outline" size={16} color="#1C1917" />
                <Text style={styles.subtleActionText}>Take photo</Text>
              </Pressable>

              <Pressable
                onPress={() => setShowManualModal(true)}
                style={({ pressed }) => [
                  styles.subtleActionBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Ionicons name="create-outline" size={16} color="#1C1917" />
                <Text style={styles.subtleActionText}>Add manually</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setShowPasteBox((prev) => !prev);
                  setShowVoicePanel(false);
                  stopVoiceListening();
                }}
                style={({ pressed }) => [
                  styles.subtleActionBtn,
                  showPasteBox && styles.subtleActionBtnActive,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Ionicons
                  name="clipboard-outline"
                  size={16}
                  color={showPasteBox ? COLORS.accent : "#1C1917"}
                />
                <Text
                  style={[
                    styles.subtleActionText,
                    showPasteBox && styles.secondaryBtnTextActive,
                  ]}
                >
                  {showPasteBox ? "Hide SMS" : "Paste SMS"}
                </Text>
              </Pressable>
            </View>

            {showPasteBox && (
              <View style={styles.pasteBox}>
                <TextInput
                  multiline
                  value={pastedText}
                  onChangeText={setPastedText}
                  placeholder="Paste English bill, UPI receipt, or disconnection notice..."
                  placeholderTextColor={COLORS.muted}
                  style={styles.pasteInput}
                />
                <Pressable
                  disabled={isBusy}
                  onPress={() => void handleAnalyzePastedText()}
                  style={styles.analyzeTextBtn}
                >
                  <Text style={styles.analyzeTextLabel}>Extract & explain</Text>
                </Pressable>
              </View>
            )}

            {userLabel ? (
              <View style={styles.sampleInlineRow}>
                <Text style={styles.sampleLabel}>Quick:</Text>
                <View style={styles.sampleRow}>
                  {(
                    [
                      { label: "+ Electricity", category: "Utility", item: "Electricity Bill" },
                      { label: "+ Rent", category: "Rent", item: "House Rent" },
                      { label: "+ Grocery", category: "Grocery", item: "Groceries" },
                      { label: "+ Medical", category: "Medical", item: "Medicines" },
                    ] as const
                  ).map((preset) => (
                    <Pressable
                      key={preset.label}
                      disabled={isBusy}
                      onPress={() => {
                        setManualPreset({
                          category: preset.category,
                          item: preset.item,
                        });
                        setShowManualModal(true);
                      }}
                      style={({ pressed }) => [
                        styles.samplePill,
                        pressed && styles.pressedOpacity,
                      ]}
                    >
                      <Text style={styles.samplePillText}>{preset.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.sampleInlineRow}>
                <Text style={styles.sampleLabel}>Demo:</Text>
                <View style={styles.sampleRow}>
                  {SAMPLE_CHIPS.map((sample) => (
                    <Pressable
                      key={sample.id}
                      disabled={isBusy}
                      onPress={() => void handleSampleBill(sample.id)}
                      style={({ pressed }) => [
                        styles.samplePill,
                        pressed && styles.pressedOpacity,
                        isBusy && styles.disabledBtn,
                      ]}
                    >
                      <Text style={styles.samplePillText}>
                        {sample.name} · {sample.amountLabel}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {/* Bottom Speak Expense Trigger */}
            <View style={styles.bottomSpeakWrap}>
              <View style={styles.bottomSpeakCenter}>
                <Pressable
                  onPress={() => {
                    if (showVoicePanel) {
                      latestWebTranscriptRef.current = "";
                      void stopVoiceListening();
                      setShowVoicePanel(false);
                    } else {
                      setShowVoicePanel(true);
                      setShowPasteBox(false);
                      void startVoiceListening();
                    }
                  }}
                  accessibilityLabel="Speak a daily expense"
                  style={({ pressed }) => [
                    styles.bottomSpeakCircle,
                    (showVoicePanel || isListeningVoice) &&
                      styles.bottomSpeakCircleActive,
                    pressed && styles.pressedOpacity,
                  ]}
                >
                  {isListeningVoice ? (
                    <AudioWaveform color={COLORS.accentInk} size={18} />
                  ) : (
                    <Ionicons
                      name={showVoicePanel ? "close" : "mic"}
                      size={24}
                      color={COLORS.accentInk}
                    />
                  )}
                </Pressable>
                <Text style={styles.bottomSpeakText}>
                  {showVoicePanel
                    ? "Close voice entry"
                    : "Speak daily expense"}
                </Text>
              </View>

              {showVoicePanel && (
                <View style={styles.voicePanel}>
                  <View style={styles.voicePanelTop}>
                    <Pressable
                      disabled={transcribingVoice}
                      onPress={() =>
                        void (isListeningVoice
                          ? stopVoiceListening()
                          : startVoiceListening())
                      }
                      style={({ pressed }) => [
                        styles.micBtn,
                        isListeningVoice && styles.micBtnActive,
                        pressed && styles.pressedOpacity,
                      ]}
                    >
                      {transcribingVoice ? (
                        <>
                          <ActivityIndicator
                            size="small"
                            color={COLORS.accentInk}
                          />
                          <Text style={styles.micBtnText}>Transcribing…</Text>
                        </>
                      ) : isListeningVoice ? (
                        <>
                          <AudioWaveform color={COLORS.accentInk} size={13} />
                          <Text style={styles.micBtnText}>
                            Listening… Tap stop
                          </Text>
                        </>
                      ) : (
                        <>
                          <Ionicons
                            name="mic"
                            size={15}
                            color={COLORS.accentInk}
                          />
                          <Text style={styles.micBtnText}>
                            Speak in {activeLangOption.label}
                          </Text>
                        </>
                      )}
                    </Pressable>
                    <Text style={styles.voiceHintText}>
                      Just say item &amp; price — e.g. &quot;Milk 36 ka, Biscuit 10 ka&quot;
                    </Text>
                  </View>

                  <TextInput
                    value={voiceTranscript}
                    onChangeText={setVoiceTranscript}
                    placeholder="Say or type item name and price (e.g. Milk 36 ka)..."
                    placeholderTextColor={COLORS.muted}
                    style={styles.voiceInput}
                    onSubmitEditing={() => void handleAddVoiceExpense()}
                  />

                  <View style={styles.voiceFooterRow}>
                    <Pressable
                      disabled={voiceSaving || !voiceTranscript.trim()}
                      onPress={() => void handleAddVoiceExpense()}
                      style={[
                        styles.analyzeTextBtn,
                        (!voiceTranscript.trim() || voiceSaving) &&
                          styles.disabledBtn,
                      ]}
                    >
                      {voiceSaving ? (
                        <ActivityIndicator
                          size="small"
                          color={COLORS.accentInk}
                        />
                      ) : (
                        <Text style={styles.analyzeTextLabel}>
                          Add to ledger
                        </Text>
                      )}
                    </Pressable>
                  </View>

                  {voiceStatusMsg && (
                    <Text style={styles.voiceStatusText}>{voiceStatusMsg}</Text>
                  )}
                </View>
              )}
            </View>

            {isBusy && loadingStep !== null && (
              <View style={styles.progressCard}>
                {LOADING_STEPS.map((step, idx) => {
                  const isDone = idx < loadingStep;
                  const isCurrent = idx === loadingStep;
                  return (
                    <View key={step} style={styles.progressStepRow}>
                      <View style={styles.progressStepIcon}>
                        {isDone ? (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={COLORS.sage}
                          />
                        ) : isCurrent ? (
                          <ActivityIndicator
                            color={COLORS.accent}
                            size="small"
                          />
                        ) : (
                          <View style={styles.progressStepDot}>
                            <Text style={styles.progressStepNum}>
                              {idx + 1}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.progressStepText,
                          isDone && styles.progressStepTextDone,
                          isCurrent && styles.progressStepTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {step.replace(/^\d+\.\s*/, "")}
                      </Text>
                      {isDone && (
                        <Text style={styles.progressDoneTag}>Done</Text>
                      )}
                      {isCurrent && (
                        <Text style={styles.progressActiveTag}>Running</Text>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {error && (
              <View style={styles.errorCard}>
                <Text style={styles.errorText}>{error}</Text>
                {lastAction && (
                  <Pressable onPress={() => void lastAction()}>
                    <Text style={styles.retryLink}>Retry</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          {/* Top-Right: Total Spent & Voice Summary */}
          <View
            style={[
              styles.unifiedCell,
              isDesktop
                ? [styles.unifiedCellDesktop, styles.colHalf]
                : styles.unifiedCellMobile,
            ]}
          >
            <View style={styles.previewTop}>
              <View>
                <Text style={styles.eyebrow}>Pending to pay</Text>
                <View style={styles.metricWithPaidRow}>
                  <Text style={styles.monoMetric}>
                    ₹{pendingAmount.toLocaleString("en-IN")}
                  </Text>
                  {paidAmount > 0 && (
                    <View style={styles.paidSummaryPill}>
                      <Ionicons
                        name="checkmark-circle"
                        size={12}
                        color={COLORS.sage}
                      />
                      <Text style={styles.paidSummaryPillText}>
                        ₹{paidAmount.toLocaleString("en-IN")} paid
                      </Text>
                    </View>
                  )}
                </View>
              </View>

              <Pressable
                onPress={() => {
                  setBudgetDraft(String(monthlyBudget));
                  setEditingBudget((prev) => !prev);
                }}
                accessibilityLabel={
                  editingBudget ? "Cancel editing budget" : "Edit monthly budget"
                }
                style={({ pressed }) => [
                  styles.editBudgetPill,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Ionicons
                  name={editingBudget ? "close" : "create-outline"}
                  size={14}
                  color={COLORS.accent}
                />
                <Text style={styles.editBudgetPillText}>
                  {editingBudget ? "Cancel" : "Edit budget"}
                </Text>
              </Pressable>
            </View>

            <Text style={styles.metricMeta}>
              ₹{totalAmount.toLocaleString("en-IN")} total · {bills.length}{" "}
              {bills.length === 1 ? "bill" : "bills"}
            </Text>

            {/* Monthly Budget Meter */}
            <View style={styles.budgetBox}>
              <View style={styles.budgetTop}>
                <Text style={styles.budgetLabel}>
                  Monthly budget: ₹{monthlyBudget.toLocaleString("en-IN")}
                </Text>
                <Text style={styles.budgetSub}>
                  {budgetUsedPct}% used
                </Text>
              </View>

              {editingBudget && (
                <View style={styles.budgetEditRow}>
                  <TextInput
                    value={budgetDraft}
                    onChangeText={setBudgetDraft}
                    keyboardType="numeric"
                    style={styles.budgetInput}
                  />
                  <Pressable
                    onPress={saveBudgetGoal}
                    style={styles.budgetSaveBtn}
                  >
                    <Text style={styles.budgetSaveText}>Save</Text>
                  </Pressable>
                </View>
              )}

              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.budgetFill,
                    { width: `${budgetUsedPct}%` },
                    budgetUsedPct >= 90 && styles.budgetFillWarn,
                  ]}
                />
              </View>
              <Text style={styles.budgetSub}>
                ₹{budgetRemaining.toLocaleString("en-IN")} remaining
              </Text>
            </View>

            <View style={styles.playerRow}>
              <Pressable
                disabled={voiceState === "loading"}
                onPress={() => void handleSpeakTotal()}
                accessibilityLabel={
                  voiceState === "playing"
                    ? "Stop voice summary"
                    : `Listen in ${activeLangOption.label}`
                }
                style={({ pressed }) => [
                  styles.listenBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                {voiceState === "loading" ? (
                  <>
                    <ActivityIndicator color={COLORS.accentInk} size="small" />
                    <Text style={styles.listenBtnText}>Loading...</Text>
                  </>
                ) : (
                  <>
                    {voiceState === "playing" ? (
                      <AudioWaveform color={COLORS.accentInk} size={14} />
                    ) : (
                      <Ionicons
                        name="play"
                        size={15}
                        color={COLORS.accentInk}
                      />
                    )}
                    <Text style={styles.listenBtnText}>
                      {voiceState === "playing"
                        ? "Stop voice"
                        : `Listen in ${activeLangOption.label}`}
                    </Text>
                  </>
                )}
              </Pressable>

              <View style={styles.paceGroup}>
                {([0.9, 1.0, 1.15] as const).map((pace) => {
                  const active = playbackPace === pace;
                  return (
                    <Pressable
                      key={pace}
                      onPress={() => onChangePace(pace)}
                      accessibilityLabel={`Set playback speed ${pace}x`}
                      style={[styles.paceBtn, active && styles.paceBtnActive]}
                    >
                      <Text
                        style={[
                          styles.paceText,
                          active && styles.paceTextActive,
                        ]}
                      >
                        {pace}x
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {Platform.OS === "web" && bills.length > 0 && (
                <Pressable
                  onPress={() => void handleCopyReport()}
                  style={styles.copyBtn}
                >
                  <Ionicons
                    name={copiedReport ? "checkmark" : "copy-outline"}
                    size={14}
                    color={COLORS.ink}
                  />
                  <Text style={styles.copyBtnText}>
                    {copiedReport ? "Copied" : "Copy report"}
                  </Text>
                </Pressable>
              )}
            </View>

            <View
              style={[
                styles.quoteStrip,
                summaryTranscript && styles.quoteStripActive,
              ]}
            >
              {summaryTranscript ? (
                <Text style={styles.quoteText}>
                  {summaryTranscript
                    .split(/(\b\d[\d,]*(?:\.\d+)?\s*(?:rupees|rupaye|bills?|din)?|₹\s*\d[\d,]*(?:\.\d+)?)/gi)
                    .map((part, idx) =>
                      /^(?:\d[\d,]*|₹)/.test(part) ? (
                        <Text key={idx} style={styles.quoteHighlight}>
                          {part}
                        </Text>
                      ) : (
                        part
                      ),
                    )}
                </Text>
              ) : (
                <Text style={styles.quotePlaceholder}>
                  {`Tap "Listen in ${activeLangOption.label}" to hear a natural spoken summary of your total spending, items, and merchants.`}
                </Text>
              )}
            </View>

            {/* Ask About My Bills Bar */}
            <View style={styles.askWrap}>
              <View style={styles.askInputRow}>
                <Ionicons
                  name="sparkles-outline"
                  size={14}
                  color={COLORS.accent}
                />
                <TextInput
                  value={askQuery}
                  onChangeText={setAskQuery}
                  onSubmitEditing={() => void handleAskBills()}
                  returnKeyType="send"
                  placeholder={
                    isListeningAsk
                      ? "Listening… speak your question"
                      : transcribingAsk
                        ? "Transcribing question…"
                        : "Ask: Which bill is due first?"
                  }
                  placeholderTextColor={COLORS.muted}
                  style={styles.askInput}
                />
                <Pressable
                  disabled={transcribingAsk || askLoading}
                  onPress={() =>
                    void (isListeningAsk
                      ? stopAskVoice(true)
                      : startAskVoice())
                  }
                  accessibilityLabel="Speak a question about your bills"
                  style={[
                    styles.askMicBtn,
                    isListeningAsk && styles.askMicBtnActive,
                  ]}
                >
                  {transcribingAsk ? (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  ) : isListeningAsk ? (
                    <AudioWaveform color={COLORS.accentInk} size={13} />
                  ) : (
                    <Ionicons
                      name="mic-outline"
                      size={15}
                      color={COLORS.accent}
                    />
                  )}
                </Pressable>
                <Pressable
                  disabled={askLoading || !askQuery.trim()}
                  onPress={() => void handleAskBills()}
                  accessibilityLabel="Ask about your bills"
                  style={[
                    styles.askSendBtn,
                    (!askQuery.trim() || askLoading) && styles.disabledBtn,
                  ]}
                >
                  {askLoading ? (
                    <ActivityIndicator size="small" color={COLORS.accentInk} />
                  ) : (
                    <Ionicons
                      name="arrow-up"
                      size={14}
                      color={COLORS.accentInk}
                    />
                  )}
                </Pressable>
              </View>
              {askAnswer && (
                <Text style={styles.askAnswerText}>{askAnswer}</Text>
              )}
            </View>

            {voiceError && <Text style={styles.errorText}>{voiceError}</Text>}
          </View>
        </View>

        {/* Hairline Horizontal Divider */}
        <View style={styles.unifiedHorizontalDivider} />

        {/* Bottom Row inside Unified Card */}
        <View style={[styles.unifiedRow, isDesktop && styles.unifiedRowDesktop]}>
          {/* Bottom-Left: Category Breakdown */}
          <View
            style={[
              styles.unifiedCell,
              isDesktop
                ? [styles.unifiedCellDesktop, styles.unifiedCellLeftBorder]
                : [styles.unifiedCellMobile, styles.unifiedCellBottomBorder],
            ]}
          >
            <View style={styles.secondaryCardHead}>
              <Text style={styles.cardTitle}>Category Breakdown</Text>
              <Text style={styles.cardSubtitle}>
                {bills.length > 0 ? `${categoryBreakdown.length} active` : "Guide"}
              </Text>
            </View>

            {categoryBreakdown.length === 0 ? (
              <View style={styles.placeholderCats}>
                {(["Utility", "Grocery", "Medical", "Rent"] as const).map((cat) => (
                  <View key={cat} style={styles.barRow}>
                    <View style={styles.barLabelRow}>
                      <Text style={styles.barCategory}>{cat}</Text>
                      <Text style={styles.barAmount}>₹0 (0%)</Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFillMuted, { width: "4%" }]} />
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.breakdownBox}>
                {categoryBreakdown.map((item) => {
                  const pct =
                    totalAmount > 0
                      ? Math.round((item.total / totalAmount) * 100)
                      : 0;
                  return (
                    <View key={item.category} style={styles.barRow}>
                      <View style={styles.barLabelRow}>
                        <Text style={styles.barCategory}>{item.category}</Text>
                        <Text style={styles.barAmount}>
                          ₹{item.total.toLocaleString("en-IN")} ({pct}%)
                        </Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            { width: `${Math.max(5, pct)}%` },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* Bottom-Right: Upcoming Due Soon & Recent Bills */}
          <View
            style={[
              styles.unifiedCell,
              isDesktop
                ? [styles.unifiedCellDesktop, styles.colHalf]
                : styles.unifiedCellMobile,
            ]}
          >
            <Text style={styles.cardTitle}>Upcoming Due Soon</Text>
            {upcomingDueBills.length === 0 ? (
              <View style={styles.emptyHelperRow}>
                <Text style={styles.mutedNote}>
                  No unpaid bills with due dates yet.
                </Text>
                <Pressable onPress={() => setShowManualModal(true)}>
                  <Text style={styles.quietAddLink}>Add bill →</Text>
                </Pressable>
              </View>
            ) : (
              upcomingDueBills.map((bill) => (
                <View key={`due-${bill.id}`} style={styles.compactListRow}>
                  <View style={styles.compactListInfo}>
                    <Text style={styles.compactListTitle} numberOfLines={1}>
                      {bill.merchant}
                    </Text>
                    <Text style={styles.compactListSub}>
                      Due {bill.dueDate ? formatShortDate(bill.dueDate) : "—"}
                      {bill.latePenalty ? ` · ${bill.latePenalty}` : ""}
                    </Text>
                  </View>
                  <View style={styles.miniActionsRow}>
                    <Pressable
                      onPress={() => void onTogglePaid(bill.id)}
                      accessibilityLabel={`Mark ${bill.merchant} paid`}
                      style={styles.miniPaidBtn}
                    >
                      <Text style={styles.miniPaidText}>Mark paid</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => scrollToSection("reminders")}
                      style={styles.miniActionBtn}
                    >
                      <Text style={styles.miniActionText}>Remind</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}

            <Text style={[styles.cardTitle, styles.recentHeading]}>
              Recent Bills
            </Text>
            {recentBills.length === 0 ? (
              <Text style={styles.mutedNote}>
                Added bills will appear here for quick playback.
              </Text>
            ) : (
              recentBills.map((bill) => (
                <View key={`rec-${bill.id}`} style={styles.compactListRow}>
                  <View style={styles.compactListInfo}>
                    <Text style={styles.compactListTitle} numberOfLines={1}>
                      {bill.item}
                    </Text>
                    <Text style={styles.compactListSub}>
                      {bill.merchant} · ₹{bill.amount.toLocaleString("en-IN")}
                    </Text>
                  </View>
                  <View style={styles.miniActionsRow}>
                    <Pressable
                      onPress={() => void handlePlaySingleBill(bill)}
                      accessibilityLabel={`Play ${bill.item}`}
                      style={styles.miniActionBtn}
                    >
                      <Text style={styles.miniActionText}>
                        {playingBillId === bill.id ? "Stop" : "▶ Play"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => onSelectBill(bill)}
                      accessibilityLabel={`Open ${bill.item}`}
                      style={styles.miniOpenBtn}
                    >
                      <Text style={styles.miniOpenText}>Open</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </View>
        </View>
        </View>
        </View>

        {/* PAGE 2: EXPENSE LEDGER */}
        <View
          style={[styles.tabSection, styles.sectionDivider]}
          onLayout={(e) =>
            recordSectionLayout("ledger", e.nativeEvent.layout.y)
          }
        >
          <View>
            <Text style={styles.eyebrow}>Expense ledger</Text>
            <Text style={styles.sectionHeading}>
              Recorded Bills & Notices ({filteredBills.length})
            </Text>
          </View>

          <View
            style={[
              styles.ledgerToolbar,
              isDesktop && styles.ledgerToolbarDesktop,
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
              style={isDesktop ? styles.filterScrollDesktop : undefined}
            >
              {FILTER_CATEGORIES.map((category) => {
                const active = selectedCategory === category;
                const subtotal =
                  category === "All"
                    ? totalAmount
                    : (categorySubtotalMap.get(category) ?? 0);
                const label =
                  bills.length > 0 && subtotal > 0
                    ? `${category} · ₹${subtotal.toLocaleString("en-IN")}`
                    : category;
                return (
                  <Pressable
                    key={category}
                    onPress={() => setSelectedCategory(category)}
                    style={[
                      styles.filterPill,
                      active && styles.filterPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        active && styles.filterPillTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.searchWrap}>
              <Ionicons name="search-outline" size={15} color={COLORS.muted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search bills..."
                placeholderTextColor={COLORS.muted}
                style={styles.searchInput}
              />
              {searchQuery.length > 0 && (
                <Pressable
                  onPress={() => setSearchQuery("")}
                  accessibilityLabel="Clear search"
                >
                  <Ionicons
                    name="close-circle"
                    size={15}
                    color={COLORS.muted}
                  />
                </Pressable>
              )}
            </View>
          </View>

          {/* Refined Totals + Sort Toolbar */}
          <View style={styles.liveTotalsBar}>
            <View style={styles.totalsStatGroup}>
              <Text style={styles.statCountText}>
                {filteredBills.length}{" "}
                {filteredBills.length === 1 ? "bill" : "bills"}
              </Text>
              <View style={styles.statDivider} />
              <Text style={styles.statLabel}>
                Total{" "}
                <Text style={styles.statValue}>
                  ₹{filteredTotals.sum.toLocaleString("en-IN")}
                </Text>
              </Text>
              <View style={styles.statDivider} />
              <Text style={styles.statLabel}>
                Pending{" "}
                <Text style={styles.statValue}>
                  ₹{filteredTotals.pending.toLocaleString("en-IN")}
                </Text>
              </Text>
              <View style={styles.statDivider} />
              <Text style={styles.statLabel}>
                Paid{" "}
                <Text style={styles.statValueSage}>
                  ₹{filteredTotals.paid.toLocaleString("en-IN")}
                </Text>
              </Text>
            </View>

            <View style={styles.toolbarRightGroup}>
              <View style={styles.sortSegmentedTrack}>
                {(
                  [
                    { key: "newest", label: "Newest" },
                    { key: "highest", label: "Highest" },
                    { key: "dueSoon", label: "Due soon" },
                  ] as const
                ).map((opt) => {
                  const active = sortBy === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => onChangeSort(opt.key)}
                      style={[
                        styles.sortSegmentBtn,
                        active && styles.sortSegmentBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sortSegmentText,
                          active && styles.sortSegmentTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {Platform.OS === "web" && (
                <>
                  <Pressable
                    onPress={() => void handleCopyReport()}
                    style={styles.copySummaryBtn}
                  >
                    <Ionicons
                      name={copiedReport ? "checkmark" : "copy-outline"}
                      size={13}
                      color={COLORS.accent}
                    />
                    <Text style={styles.copySummaryText}>
                      {copiedReport ? "Copied" : "Copy"}
                    </Text>
                  </Pressable>
                  {bills.length > 0 && (
                    <Pressable
                      onPress={handleExportCsv}
                      style={styles.copySummaryBtn}
                    >
                      <Ionicons
                        name="download-outline"
                        size={13}
                        color={COLORS.accent}
                      />
                      <Text style={styles.copySummaryText}>Export CSV</Text>
                    </Pressable>
                  )}
                </>
              )}

              {hasPaid && (
                <Pressable onPress={() => void onClearPaid()}>
                  <Text style={styles.clearPaidText}>Clear paid</Text>
                </Pressable>
              )}
            </View>
          </View>

          {filteredBills.length === 0 ? (
            <View style={styles.templatesWrap}>
              {selectedCategory === "All" && !searchQuery ? (
                <View style={styles.emptyLedgerCard}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons
                      name="document-text-outline"
                      size={26}
                      color={COLORS.muted}
                    />
                  </View>
                  <Text style={styles.emptyLedgerTitle}>
                    No bills recorded yet
                  </Text>
                  <View style={styles.emptyActionRow}>
                    <Pressable
                      disabled={isBusy}
                      onPress={() => void handleUploadDocument()}
                      style={styles.emptyPrimaryPill}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={15}
                        color={COLORS.accentInk}
                      />
                      <Text style={styles.emptyPrimaryText}>
                        Upload Bill / PDF
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setShowManualModal(true)}
                      style={styles.emptyOutlinePill}
                    >
                      <Ionicons
                        name="create-outline"
                        size={15}
                        color={COLORS.ink}
                      />
                      <Text style={styles.emptyOutlineText}>Add Manually</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text style={styles.templatesIntro}>
                  No matching bills for this filter.
                </Text>
              )}

              {selectedCategory === "All" && !searchQuery && (
                <View style={styles.supportedDocsSection}>
                  <Text style={styles.templatesIntro}>Supported documents</Text>
                  <View
                    style={[
                      styles.supportedDocsGrid,
                      isDesktop && styles.supportedDocsGridDesktop,
                    ]}
                  >
                    {[
                      {
                        icon: "flash-outline" as const,
                        label: "Utility Bills & PDFs",
                        sub: "Electricity, water, gas",
                      },
                      {
                        icon: "phone-portrait-outline" as const,
                        label: "UPI Screenshots",
                        sub: "GPay, PhonePe, Paytm",
                      },
                      {
                        icon: "basket-outline" as const,
                        label: "Grocery & Pharmacy Receipts",
                        sub: "BigBasket, Apollo",
                      },
                      {
                        icon: "business-outline" as const,
                        label: "Bank / Society Notices",
                        sub: "Maintenance & bank letters",
                      },
                    ].map((doc) => (
                      <Pressable
                        key={doc.label}
                        disabled={isBusy}
                        onPress={() => void handleUploadDocument()}
                        style={({ pressed }) => [
                          styles.supportedDocTile,
                          pressed && styles.pressedOpacity,
                        ]}
                      >
                        <Ionicons
                          name={doc.icon}
                          size={18}
                          color={COLORS.accent}
                        />
                        <View style={styles.supportedDocCopy}>
                          <Text style={styles.supportedDocText}>
                            {doc.label}
                          </Text>
                          <Text style={styles.supportedDocSub}>{doc.sub}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>
          ) : (
            <View
              style={[styles.cardsGrid, isDesktop && styles.cardsGridDesktop]}
            >
              {filteredBills.map((bill) => {
                const isPlayingThis = playingBillId === bill.id;
                const displayCat = bill.customCategory || bill.category;
                return (
                  <Pressable
                    key={bill.id}
                    onPress={() => onSelectBill(bill)}
                    style={({ pressed }) => [
                      styles.billCard,
                      isDesktop &&
                        filteredBills.length > 1 &&
                        styles.billCardDesktop,
                      isDesktop &&
                        filteredBills.length === 1 &&
                        styles.billCardFull,
                      bill.paid && styles.billCardPaid,
                      pressed && styles.billCardPressed,
                    ]}
                  >
                    <View style={styles.iconBox}>
                      <Ionicons
                        name={getCategoryIcon(bill.category)}
                        size={19}
                        color={bill.paid ? COLORS.muted : COLORS.accent}
                      />
                    </View>

                    <View style={styles.billCenter}>
                      <Text
                        style={[
                          styles.billItem,
                          bill.paid && styles.billItemPaid,
                        ]}
                        numberOfLines={1}
                      >
                        {bill.item}
                      </Text>
                      <Text style={styles.billMerchant} numberOfLines={1}>
                        {bill.merchant} · {displayCat}
                        {bill.billType ? ` (${bill.billType})` : ""}
                      </Text>

                      {(bill.dueDate || bill.notificationId || bill.paid) && (
                        <View style={styles.statusPillsRow}>
                          {bill.dueDate && !bill.paid && (
                            <View style={styles.duePill}>
                              <Text style={styles.duePillText}>
                                Due {formatShortDate(bill.dueDate)}
                              </Text>
                            </View>
                          )}
                          {bill.notificationId &&
                            !bill.paid &&
                            (() => {
                              const remMs = bill.reminderAt
                                ? new Date(bill.reminderAt).getTime()
                                : NaN;
                              const isDelivered =
                                Number.isFinite(remMs) && remMs <= nowMs;
                              return (
                                <View
                                  style={
                                    isDelivered
                                      ? styles.sagePill
                                      : styles.activeRemPill
                                  }
                                >
                                  <Text
                                    style={
                                      isDelivered
                                        ? styles.sagePillText
                                        : styles.activeRemPillText
                                    }
                                  >
                                    {isDelivered
                                      ? "Delivered"
                                      : "Reminder active"}
                                  </Text>
                                </View>
                              );
                            })()}
                          {bill.paid && (
                            <View style={styles.sagePill}>
                              <Text style={styles.sagePillText}>Paid</Text>
                            </View>
                          )}
                        </View>
                      )}
                    </View>

                    <View style={styles.billRight}>
                      <Text
                        style={[
                          styles.billAmount,
                          bill.paid && styles.billAmountPaid,
                        ]}
                      >
                        ₹{bill.amount.toLocaleString("en-IN")}
                      </Text>
                      <View style={styles.ghostActions}>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            void handlePlaySingleBill(bill);
                          }}
                          hitSlop={8}
                          accessibilityLabel={`Play ${bill.item}`}
                          style={styles.ghostIconBtn}
                        >
                          <Ionicons
                            name={
                              isPlayingThis
                                ? "pause-circle"
                                : "volume-medium-outline"
                            }
                            size={18}
                            color={isPlayingThis ? COLORS.accent : COLORS.muted}
                          />
                        </Pressable>

                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            void onTogglePaid(bill.id);
                          }}
                          hitSlop={8}
                          accessibilityLabel={`Mark ${bill.item} as paid`}
                          style={styles.ghostIconBtn}
                        >
                          <Ionicons
                            name={
                              bill.paid
                                ? "checkmark-circle"
                                : "checkmark-circle-outline"
                            }
                            size={18}
                            color={bill.paid ? COLORS.sage : COLORS.muted}
                          />
                        </Pressable>

                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            void handleDelete(bill.id);
                          }}
                          hitSlop={8}
                          accessibilityLabel={`Delete ${bill.item}`}
                          style={styles.ghostIconBtn}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={17}
                            color={COLORS.danger}
                          />
                        </Pressable>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* PAGE 3: SMART PAYMENT REMINDERS */}
        <View
          style={[
            styles.tabSection,
            styles.remindersDivider,
            isDesktop && styles.remindersDividerDesktop,
          ]}
          onLayout={(e) =>
            recordSectionLayout("reminders", e.nativeEvent.layout.y)
          }
        >
          <RemindersView
            bills={bills}
            selectedLanguage={selectedLanguage}
            onAddBill={onAddBill}
            onTogglePaid={onTogglePaid}
            onUpdateBill={onUpdateBill}
            onSelectBill={onSelectBill}
          />
        </View>

        {/* PAGE 4: SARVAM AI PIPELINE */}
        <View
          style={[styles.tabSection, styles.sectionDivider]}
          onLayout={(e) =>
            recordSectionLayout("pipeline", e.nativeEvent.layout.y)
          }
        >
          <PipelineView
            latestBill={bills[0] ?? null}
            selectedLanguage={selectedLanguage}
          />
        </View>

        {/* FAQ SECTION */}
        <View
          style={[styles.tabSection, styles.sectionDivider]}
          onLayout={(e) => recordSectionLayout("faq", e.nativeEvent.layout.y)}
        >
          <FaqSection />
        </View>
        </View>
      </ScrollView>

      {/* Pinned Compact Footer Strip (44px) */}
      {isDesktop && (
        <View style={styles.footerShell}>
          <View style={styles.footerInner}>
            <Text style={styles.footerText}>
              KagazSaathi · Sarvam Year-End Hackathon (Save More Money)
            </Text>
            <Text style={styles.footerMeta}>
              {bills.length} bills · ₹{totalAmount.toLocaleString("en-IN")}{" "}
              tracked
            </Text>
          </View>
        </View>
      )}

      {/* Undo Toast on Delete */}
      {undoItem && (
        <View style={styles.undoContainer} pointerEvents="box-none">
          <View style={styles.undoToast}>
            <Text style={styles.undoText} numberOfLines={1}>
              Removed {undoItem.item}
            </Text>
            <Pressable
              onPress={() => void onUndoDelete()}
              accessibilityLabel="Undo delete bill"
              style={styles.undoBtn}
            >
              <Text style={styles.undoBtnText}>Undo</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Detached Bottom Floating Navigation Dock (mobile only) */}
      {!isDesktop && (() => {
        const isMobileWeb = Platform.OS === "web";
        const dockTabs = [
          {
            key: "overview" as const,
            label: "Home",
            icon: "home-outline" as const,
            badge: 0,
          },
          {
            key: "ledger" as const,
            label: isMobileWeb ? "Ledger" : `Ledger (${bills.length})`,
            icon: "receipt-outline" as const,
            badge: isMobileWeb ? bills.length : 0,
          },
          {
            key: "reminders" as const,
            label: isMobileWeb ? "Alerts" : `Alerts (${upcomingCount})`,
            icon: "calendar-outline" as const,
            badge: isMobileWeb ? upcomingCount : 0,
          },
          {
            key: "pipeline" as const,
            label: "AI",
            icon: "git-network-outline" as const,
            badge: 0,
          },
          {
            key: "faq" as const,
            label: "FAQ",
            icon: "help-circle-outline" as const,
            badge: 0,
          },
        ];
        return (
          <View
            style={[
              styles.dockContainer,
              isMobileWeb && styles.dockContainerWebMobile,
            ]}
            pointerEvents="box-none"
          >
            <View
              style={[
                styles.floatingDock,
                isMobileWeb && styles.floatingDockWebMobile,
              ]}
            >
              {dockTabs.map((tab) => {
                const active = activeTab === tab.key;
                if (isMobileWeb) {
                  return (
                    <Pressable
                      key={tab.key}
                      onPress={() => scrollToSection(tab.key)}
                      hitSlop={4}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      style={styles.dockItemWebMobile}
                    >
                      <View
                        style={[
                          styles.dockIconWrapWebMobile,
                          active && styles.dockIconWrapActiveWebMobile,
                        ]}
                      >
                        <Ionicons
                          name={tab.icon}
                          size={19}
                          color={active ? COLORS.accentInk : COLORS.muted}
                        />
                        {tab.badge > 0 && (
                          <View style={styles.dockBadgeWebMobile}>
                            <Text style={styles.dockBadgeTextWebMobile}>
                              {tab.badge > 99 ? "99+" : tab.badge}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.dockTextWebMobile,
                          active && styles.dockTextActiveWebMobile,
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                }

                return (
                  <Pressable
                    key={tab.key}
                    onPress={() => scrollToSection(tab.key)}
                    hitSlop={4}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[styles.dockItem, active && styles.dockItemActive]}
                  >
                    <Ionicons
                      name={tab.icon}
                      size={16}
                      color={active ? COLORS.accentInk : COLORS.muted}
                    />
                    <Text
                      style={[
                        styles.dockText,
                        active && styles.dockTextActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })()}

      <ManualBillModal
        visible={showManualModal}
        selectedLanguage={selectedLanguage}
        initialPreset={manualPreset}
        onClose={() => {
          setShowManualModal(false);
          setManualPreset(null);
        }}
        onSaveBill={onAddBill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  rootWebFullHeight: {
    minHeight: "100vh" as unknown as number,
  },
  container: { flex: 1, backgroundColor: "transparent", zIndex: 1 },
  canvas: {
    position: "relative",
    width: "100%",
    flexGrow: 1,
  },
  contentColumn: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 88,
    gap: 12,
    zIndex: 1,
  },
  contentColumnDesktop: {
    paddingHorizontal: 36,
    paddingTop: 20,
    paddingBottom: 48,
    maxWidth: 1140,
    width: "100%",
    alignSelf: "center",
    gap: 16,
    flexGrow: 1,
  },
  stickyHeaderShell: {
    height: 60,
    justifyContent: "center",
    backgroundColor: COLORS.bg,
    borderBottomWidth: 1,
    borderBottomColor: "#EAE5DC",
    zIndex: 30,
  },
  stickyHeaderShellMobile: {
    height: undefined,
    minHeight: 58,
    paddingTop: Platform.OS === "android" ? 18 : 10,
    paddingBottom: 10,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 18,
  },
  topBarMobile: {
    paddingHorizontal: 12,
    gap: 8,
  },
  topBarDesktop: {
    maxWidth: 1140,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 36,
  },
  tabSection: {
    gap: 14,
  },
  sectionDivider: {
    paddingTop: 28,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#EAE5DC",
  },
  remindersDivider: {
    paddingTop: 32,
    marginTop: 48,
    borderTopWidth: 1,
    borderTopColor: "#E2D9DF",
  },
  remindersDividerDesktop: {
    paddingTop: 48,
    marginTop: 64,
  },
  loadSampleMonthBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
    ...SOFT_SHADOW,
  },
  loadSampleMonthText: {
    color: COLORS.accentInk,
    fontSize: 14.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  sampleLoadedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    backgroundColor: COLORS.sageBg,
    borderColor: "rgba(42, 89, 62, 0.25)",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sampleLoadedText: {
    color: COLORS.sage,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  kpiCardSaved: {
    backgroundColor: COLORS.sageBg,
    borderColor: "rgba(42, 89, 62, 0.28)",
  },
  askWrap: {
    gap: 6,
  },
  askInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 5,
  },
  askInput: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 13,
    fontFamily: FONTS.body,
    paddingVertical: 4,
    borderWidth: 0,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
  },
  askSendBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  askMicBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  askMicBtnActive: {
    backgroundColor: COLORS.sage,
  },
  askAnswerText: {
    color: COLORS.accent,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "500",
    fontFamily: FONTS.body,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  miniPaidBtn: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  miniPaidText: {
    color: COLORS.sage,
    fontSize: 11.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  voicePanel: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  voicePanelTop: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  micBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  micBtnActive: {
    backgroundColor: COLORS.sage,
  },
  micBtnText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  voiceHintText: {
    color: COLORS.muted,
    fontSize: 12,
    fontFamily: FONTS.body,
    flexShrink: 1,
  },
  voiceInput: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.ink,
    fontSize: 13.5,
    fontFamily: FONTS.body,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
  },
  voiceFooterRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  voiceStatusText: {
    color: COLORS.sage,
    fontSize: 12.5,
    fontWeight: "600",
    lineHeight: 18,
    fontFamily: FONTS.body,
  },
  bottomSpeakWrap: {
    marginTop: "auto",
    paddingTop: 14,
    gap: 10,
  },
  bottomSpeakCenter: {
    alignItems: "center",
    gap: 8,
  },
  bottomSpeakCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
    ...SOFT_SHADOW,
  },
  bottomSpeakCircleActive: {
    backgroundColor: COLORS.sage,
  },
  bottomSpeakText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  footerShell: {
    height: 44,
    justifyContent: "center",
    borderTopWidth: 1,
    borderTopColor: "#EAE5DC",
    backgroundColor: COLORS.bg,
  },
  footerInner: {
    maxWidth: 1140,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 36,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  smartInsightStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: COLORS.sageBg,
    borderColor: "rgba(42, 89, 62, 0.18)",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  smartInsightText: {
    color: COLORS.sage,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
    flex: 1,
  },
  secondaryCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    gap: 10,
    ...SOFT_SHADOW,
  },
  secondaryCardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  placeholderCats: { gap: 8 },
  barFillMuted: {
    height: "100%",
    backgroundColor: COLORS.line,
    borderRadius: 999,
  },
  mutedNote: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontFamily: FONTS.body,
  },
  recentHeading: { marginTop: 6 },
  compactListRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  compactListInfo: { flex: 1, gap: 2 },
  compactListTitle: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  compactListSub: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },
  miniActionsRow: { flexDirection: "row", gap: 6 },
  miniActionBtn: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  miniActionText: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  miniOpenBtn: {
    backgroundColor: "#F7F4F1",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  miniOpenText: {
    color: COLORS.ink,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  emptyHelperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 6,
  },
  quietAddLink: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  dropzoneBox: {
    flex: 1,
    minHeight: 92,
    borderStyle: "dashed",
    borderWidth: 1,
    borderColor: "#EAE5DC",
    backgroundColor: "#FAF8F5",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
    marginTop: 2,
  },
  dropzoneText: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    fontFamily: FONTS.body,
  },
  liveTotalsBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 12,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    ...SOFT_SHADOW,
  },
  totalsStatGroup: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
  },
  statCountText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  statDivider: {
    width: 1,
    height: 14,
    backgroundColor: "#EAE5DC",
  },
  statLabel: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  statValue: {
    color: COLORS.ink,
    fontWeight: "700",
  },
  statValueSage: {
    color: COLORS.sage,
    fontWeight: "700",
  },
  toolbarRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  sortSegmentedTrack: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F7F4F1",
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  sortSegmentBtn: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sortSegmentBtnActive: {
    backgroundColor: "#FFFFFF",
    ...SOFT_SHADOW,
  },
  sortSegmentText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  sortSegmentTextActive: {
    color: COLORS.accent,
    fontWeight: "700",
  },
  clearPaidText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  copySummaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  copySummaryText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  emptyLedgerCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "#EAE5DC",
    borderWidth: 1,
    borderRadius: 16,
    padding: 32,
    alignItems: "center",
    gap: 14,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 999,
    backgroundColor: "#F7F4F1",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyLedgerTitle: {
    color: COLORS.ink,
    fontSize: 18,
    fontWeight: "700",
    fontFamily: FONTS.display,
  },
  emptyActionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
  },
  emptyPrimaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  emptyPrimaryText: {
    color: COLORS.accentInk,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  emptyOutlinePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#FFFFFF",
    borderColor: "#EAE5DC",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  emptyOutlineText: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  supportedDocsSection: { gap: 10, marginTop: 8 },
  supportedDocsGrid: { gap: 10 },
  supportedDocsGridDesktop: { flexDirection: "row", gap: 12 },
  supportedDocTile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  supportedDocCopy: {
    flex: 1,
    gap: 2,
  },
  supportedDocText: {
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  supportedDocSub: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },
  pageBand: {
    gap: 18,
    paddingTop: 22,
    paddingBottom: 28,
  },
  kpiGrid: {
    gap: 10,
  },
  kpiGridMobile: {
    flexDirection: "row",
    flexWrap: "nowrap",
    justifyContent: "space-between",
    gap: 6,
  },
  kpiGridDesktop: {
    flexDirection: "row",
    gap: 12,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 4,
    ...SOFT_SHADOW,
  },
  kpiCardMobile: {
    flex: 1,
    minWidth: 0,
    borderRadius: 11,
    paddingHorizontal: 7,
    paddingVertical: 8,
    gap: 2,
  },
  kpiLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  kpiLabelMobile: {
    fontSize: 9.5,
  },
  kpiValue: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: "700",
    fontFamily: FONTS.mono,
    letterSpacing: -0.5,
  },
  kpiValueMobile: {
    fontSize: 13.5,
    letterSpacing: -0.4,
  },
  kpiValueSage: {
    color: COLORS.sage,
  },
  kpiMeta: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },
  kpiMetaMobile: {
    fontSize: 9,
  },
  brandWrap: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandWrapMobile: { gap: 6, flexShrink: 1 },
  wordmark: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.5,
  },
  wordmarkMobile: {
    fontSize: 17.5,
  },
  brandLogo: {
    width: 205,
    height: 56,
  },
  brandLogoMobile: {
    width: 158,
    height: 46,
  },
  badgePill: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  headerNavTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 22,
  },
  headerNavTab: {
    paddingVertical: 6,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  headerNavTabActive: {
    borderBottomColor: COLORS.accent,
  },
  headerNavTabText: {
    color: COLORS.muted,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  headerNavTabTextActive: {
    color: COLORS.ink,
    fontWeight: "700",
  },
  backOnboardingBtn: {
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  headerRightGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    zIndex: 40,
  },
  signInPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  signInText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  accountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingLeft: 10,
    paddingRight: 8,
    paddingVertical: 6,
    maxWidth: 210,
  },
  accountDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: COLORS.sage,
  },
  accountName: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
    maxWidth: 110,
  },
  signOutBtn: {
    paddingLeft: 6,
    borderLeftWidth: 1,
    borderLeftColor: COLORS.line,
  },
  signOutText: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  langDropdownWrap: {
    position: "relative",
    zIndex: 30,
  },
  langDropdownPill: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  langDropdownText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  langMenu: {
    position: "absolute",
    top: 40,
    right: 0,
    minWidth: 140,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 4,
    zIndex: 40,
    ...SOFT_SHADOW,
  },
  langMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  langMenuItemActive: {
    backgroundColor: COLORS.accentSoft,
  },
  langMenuItemText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  langMenuItemTextActive: {
    color: COLORS.accent,
    fontWeight: "700",
  },

  // Centered Impactful Header
  dashboardHeader: {
    alignItems: "center",
    paddingTop: 20,
    paddingBottom: 12,
    gap: 10,
  },
  dashboardHeaderMobile: {
    paddingTop: 4,
    paddingBottom: 4,
    gap: 5,
  },
  dashboardTitle: {
    color: COLORS.ink,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.7,
    textAlign: "center",
  },
  dashboardTitleDesktop: {
    fontSize: 44,
    lineHeight: 52,
    letterSpacing: -1.3,
  },
  dashboardTitleAccent: {
    color: COLORS.accent,
  },
  dashboardSubtitle: {
    color: COLORS.muted,
    fontSize: 14.5,
    lineHeight: 22,
    fontWeight: "500",
    fontFamily: FONTS.body,
    textAlign: "center",
    maxWidth: 600,
  },
  dashboardSubtitleDesktop: {
    fontSize: 16,
    lineHeight: 24,
  },
  eyebrow: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },

  unifiedCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 20,
    overflow: "hidden",
    ...SOFT_SHADOW,
  },
  unifiedRow: {
    flexDirection: "column",
  },
  unifiedRowDesktop: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  unifiedCell: {
    padding: 24,
    gap: 14,
  },
  unifiedCellDesktop: {
    flex: 1,
  },
  unifiedCellMobile: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto",
    padding: 16,
    gap: 11,
  },
  unifiedCellLeftBorder: {
    borderRightWidth: 1,
    borderRightColor: COLORS.line,
  },
  unifiedCellBottomBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  unifiedHorizontalDivider: {
    height: 1,
    backgroundColor: COLORS.line,
  },
  splitGrid: { gap: 18 },
  splitGridDesktop: { flexDirection: "row", alignItems: "stretch", gap: 22 },
  colHalf: { flex: 1 },

  // Composer Card
  composerCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 22,
    gap: 14,
    ...SOFT_SHADOW,
  },
  composerHead: {
    gap: 6,
    paddingBottom: 6,
  },
  composerTitle: {
    color: COLORS.ink,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.6,
  },
  composerSubtitle: {
    color: COLORS.muted,
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: FONTS.body,
  },
  cardHeader: { gap: 2 },
  cardTitle: {
    color: COLORS.ink,
    fontSize: 18,
    fontWeight: "700",
    fontFamily: FONTS.display,
    letterSpacing: -0.3,
  },
  cardSubtitle: {
    color: COLORS.muted,
    fontSize: 13,
    fontFamily: FONTS.body,
  },
  primaryBtnFull: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: COLORS.accentInk,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  secondaryActionRow: {
    flexDirection: "row",
    gap: 8,
  },
  subtleActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
  },
  subtleActionBtnActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accent,
  },
  subtleActionText: {
    color: "#1C1917",
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  secondaryBtnTextActive: { color: COLORS.accent },
  pressedOpacity: { opacity: 0.85 },
  disabledBtn: { opacity: 0.5 },

  pasteBox: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  pasteInput: {
    minHeight: 74,
    color: COLORS.ink,
    fontSize: 13.5,
    fontFamily: FONTS.body,
    textAlignVertical: "top",
  },
  analyzeTextBtn: {
    alignSelf: "flex-end",
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  analyzeTextLabel: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  sampleInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 4,
  },
  sampleLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  sampleRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  samplePill: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  samplePillText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  progressCard: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 8,
  },
  progressStepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  progressStepIcon: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  progressStepDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
  progressStepNum: {
    fontSize: 10.5,
    fontWeight: "700",
    color: COLORS.muted,
    fontFamily: FONTS.mono,
  },
  progressStepText: {
    flex: 1,
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  progressStepTextDone: {
    color: COLORS.sage,
    fontWeight: "600",
  },
  progressStepTextActive: {
    color: COLORS.ink,
    fontWeight: "700",
  },
  progressDoneTag: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.sage,
    backgroundColor: COLORS.sageBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    fontFamily: FONTS.body,
  },
  progressActiveTag: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    fontFamily: FONTS.body,
  },
  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontFamily: FONTS.body,
    flex: 1,
  },
  retryLink: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontWeight: "700",
    textDecorationLine: "underline",
  },

  // Preview Card
  previewCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 24,
    gap: 16,
    ...SOFT_SHADOW,
  },
  previewTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  editBudgetPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  editBudgetPillText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  monoMetric: {
    color: COLORS.ink,
    fontSize: 38,
    fontWeight: "700",
    fontFamily: FONTS.mono,
    letterSpacing: 0,
  },
  metricWithPaidRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  paidSummaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.sageBg,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  paidSummaryPillText: {
    color: COLORS.sage,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  inspectJsonLink: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  inspectJsonLinkText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  metricMeta: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  budgetBox: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    gap: 6,
  },
  budgetTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  budgetLabel: {
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  underlineLink: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
    textDecorationLine: "underline",
  },
  budgetEditRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  budgetInput: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    color: COLORS.ink,
    fontSize: 13,
  },
  budgetSaveBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  budgetSaveText: {
    color: COLORS.accentInk,
    fontSize: 12,
    fontWeight: "700",
  },
  budgetFill: {
    height: "100%",
    backgroundColor: COLORS.sage,
    borderRadius: 999,
  },
  budgetFillWarn: { backgroundColor: COLORS.danger },
  budgetSub: { color: COLORS.muted, fontSize: 12, fontFamily: FONTS.body },

  breakdownBox: { gap: 7 },
  barRow: { gap: 4 },
  barLabelRow: { flexDirection: "row", justifyContent: "space-between" },
  barCategory: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  barAmount: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: "600",
    fontFamily: FONTS.mono,
  },
  barTrack: {
    height: 5,
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    backgroundColor: COLORS.accent,
    borderRadius: 999,
  },

  playerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  listenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  listenBtnText: {
    color: COLORS.accentInk,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  copyBtnText: {
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  quoteStrip: {
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  quoteStripActive: {
    backgroundColor: COLORS.card,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.accent,
  },
  quoteText: {
    color: COLORS.ink,
    fontSize: 14.5,
    fontWeight: "600",
    lineHeight: 22.5,
    letterSpacing: -0.1,
    fontFamily: FONTS.body,
  },
  quoteHighlight: {
    color: COLORS.accent,
    fontWeight: "800",
    fontFamily: FONTS.body,
  },
  quotePlaceholder: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FONTS.body,
  },

  // Sections (hairline-1px divider)
  sectionBlock: {
    gap: 16,
    paddingTop: 28,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  ledgerToolbar: {
    gap: 10,
  },
  ledgerToolbarDesktop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  filterScrollDesktop: {
    flexShrink: 1,
  },
  sectionHeading: {
    color: COLORS.ink,
    fontSize: 24,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingLeft: 14,
    paddingRight: 16,
    paddingVertical: 8,
    minWidth: 220,
  },
  searchInput: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 13.5,
    fontFamily: FONTS.body,
    paddingVertical: 0,
  },
  filterRow: { gap: 7, alignItems: "center" },
  filterPill: {
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterPillActive: { backgroundColor: COLORS.accent },
  filterPillText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  filterPillTextActive: { color: COLORS.accentInk },
  sortActionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sortGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  sortDot: { color: COLORS.muted, fontSize: 12 },
  sortLabel: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  sortLabelActive: { color: COLORS.ink, fontWeight: "700" },

  // Templates & Ledger Cards
  templatesWrap: { gap: 14, marginTop: 16, paddingBottom: 64 },
  templatesIntro: {
    color: COLORS.muted,
    fontSize: 13.5,
    fontWeight: "500",
    fontFamily: FONTS.body,
  },
  cardsGrid: { gap: 12, paddingBottom: 16 },
  cardsGridDesktop: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
  },
  templateCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    ...SOFT_SHADOW,
  },
  tplDueNote: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
    marginTop: 2,
  },
  tplRight: { alignItems: "flex-end", gap: 6 },
  useTemplateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  useTemplateText: {
    color: COLORS.accentInk,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  billCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    ...SOFT_SHADOW,
  },
  billCardDesktop: { width: "49%" },
  billCardFull: { width: "100%" },
  billCardPaid: { opacity: 0.65 },
  billCardPressed: { borderColor: COLORS.accent },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  billCenter: { flex: 1, gap: 2 },
  billItem: {
    color: COLORS.ink,
    fontSize: 15.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  billItemPaid: { textDecorationLine: "line-through", color: COLORS.muted },
  billMerchant: {
    color: COLORS.muted,
    fontSize: 13,
    fontFamily: FONTS.body,
  },
  statusPillsRow: { flexDirection: "row", gap: 6, marginTop: 4 },
  duePill: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  duePillText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  sagePill: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  sagePillText: {
    color: COLORS.sage,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  activeRemPill: {
    backgroundColor: COLORS.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  activeRemPillText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  billRight: { alignItems: "flex-end", gap: 5 },
  billAmount: {
    color: COLORS.ink,
    fontSize: 17,
    fontWeight: "700",
    fontFamily: FONTS.mono,
  },
  billAmountPaid: { color: COLORS.muted },
  ghostActions: { flexDirection: "row", alignItems: "center", gap: 4 },
  ghostIconBtn: { padding: 4 },

  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  footerText: { color: COLORS.muted, fontSize: 12.5, fontFamily: FONTS.body },
  footerMeta: {
    color: COLORS.muted,
    fontSize: 12,
    fontFamily: FONTS.mono,
  },

  // Bottom Floating Dock (56px)
  dockContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 14,
    alignItems: "center",
    paddingHorizontal: 10,
    zIndex: 50,
    elevation: 12,
  },
  floatingDock: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    padding: 5,
    gap: 3,
    ...SOFT_SHADOW,
  },
  dockItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 10,
    minHeight: 40,
    borderRadius: 999,
  },
  dockItemActive: { backgroundColor: COLORS.accent },
  dockText: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  dockTextActive: { color: COLORS.accentInk, fontWeight: "700" },
  dockContainerWebMobile: {
    bottom: 8,
    paddingHorizontal: 8,
    paddingBottom: "env(safe-area-inset-bottom)" as unknown as number,
  },
  floatingDockWebMobile: {
    width: "100%",
    maxWidth: "100%",
    boxSizing: "border-box" as unknown as undefined,
    justifyContent: "space-around",
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 2,
    overflow: "hidden",
  },
  dockItemWebMobile: {
    flex: 1,
    minWidth: 0,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  dockIconWrapWebMobile: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  dockIconWrapActiveWebMobile: {
    backgroundColor: COLORS.accent,
  },
  dockBadgeWebMobile: {
    position: "absolute",
    top: -3,
    right: -1,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.card,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  dockBadgeTextWebMobile: {
    color: COLORS.accentInk,
    fontSize: 8.5,
    fontWeight: "800",
    fontFamily: FONTS.mono,
  },
  dockTextWebMobile: {
    color: COLORS.muted,
    fontSize: 10.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
    textAlign: "center",
  },
  dockTextActiveWebMobile: {
    color: COLORS.accent,
    fontWeight: "700",
  },

  // Reliability & UX Banners
  offlineBanner: {
    backgroundColor: COLORS.dangerBg,
    borderColor: "rgba(180, 35, 24, 0.22)",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  offlineTextWrap: { flex: 1, gap: 2 },
  offlineTitle: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  offlineSub: {
    color: COLORS.muted,
    fontSize: 12,
    fontFamily: FONTS.mono,
  },
  offlineRetryBtn: {
    backgroundColor: COLORS.danger,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  offlineRetryText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },

  duplicateBanner: {
    backgroundColor: COLORS.accentSoft,
    borderColor: "rgba(109, 40, 73, 0.25)",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  duplicateText: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  duplicateActions: { flexDirection: "row", gap: 8 },
  duplicateAddBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  duplicateAddText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  duplicateDismissBtn: {
    backgroundColor: COLORS.card,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  duplicateDismissText: {
    color: COLORS.muted,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  insightsBox: {
    backgroundColor: COLORS.sageBg,
    borderRadius: 12,
    padding: 11,
    gap: 4,
  },
  riskCallout: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  spikeCallout: {
    color: COLORS.sage,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },

  playingPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: "#A7F3D0",
  },
  paceGroup: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  paceBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  paceBtnActive: {
    backgroundColor: COLORS.card,
  },
  paceText: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: FONTS.mono,
  },
  paceTextActive: {
    color: COLORS.accent,
    fontWeight: "700",
  },

  undoContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 78,
    alignItems: "center",
    paddingHorizontal: 16,
  },
  undoToast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    ...SOFT_SHADOW,
  },
  undoText: {
    color: COLORS.accentInk,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
    maxWidth: 220,
  },
  undoBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  undoBtnText: {
    color: COLORS.accentInk,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
});
