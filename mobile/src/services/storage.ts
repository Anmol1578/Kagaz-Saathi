import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  Bill,
  BillCategory,
  SortOption,
  SupportedLanguage,
} from "../types/bill";

const STORAGE_KEY = "@kagazsaathi/expense_bills_v2";
const PREFS_KEY = "@kagazsaathi/user_prefs_v1";

export type PlaybackPace = 0.9 | 1.0 | 1.15;

export interface UserPreferences {
  selectedLanguage: SupportedLanguage;
  monthlyBudget: number;
  sortBy: SortOption;
  playbackPace: PlaybackPace;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  selectedLanguage: "hi-IN",
  monthlyBudget: 15000,
  sortBy: "newest",
  playbackPace: 1.0,
};

export async function loadPreferences(): Promise<UserPreferences> {
  const raw = await AsyncStorage.getItem(PREFS_KEY);
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      selectedLanguage: parsed.selectedLanguage ?? "hi-IN",
      monthlyBudget:
        typeof parsed.monthlyBudget === "number" && parsed.monthlyBudget > 0
          ? parsed.monthlyBudget
          : 15000,
      sortBy: parsed.sortBy ?? "newest",
      playbackPace:
        parsed.playbackPace === 0.9 ||
        parsed.playbackPace === 1.0 ||
        parsed.playbackPace === 1.15
          ? parsed.playbackPace
          : 1.0,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export async function loadBills(): Promise<Bill[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Bill[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveBills(bills: Bill[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(bills));
}

export async function addBillToLedger(bill: Bill): Promise<Bill[]> {
  const existing = await loadBills();
  const updated = [bill, ...existing.filter((item) => item.id !== bill.id)];
  await saveBills(updated);
  return updated;
}

export async function removeBillFromLedger(id: string): Promise<Bill[]> {
  const existing = await loadBills();
  const updated = existing.filter((item) => item.id !== id);
  await saveBills(updated);
  return updated;
}

export async function updateBillInLedger(updatedBill: Bill): Promise<Bill[]> {
  const existing = await loadBills();
  const updated = existing.map((item) =>
    item.id === updatedBill.id ? updatedBill : item,
  );
  await saveBills(updated);
  return updated;
}

export async function toggleBillPaidInLedger(id: string): Promise<Bill[]> {
  const existing = await loadBills();
  const updated = existing.map((item) =>
    item.id === id ? { ...item, paid: !item.paid } : item,
  );
  await saveBills(updated);
  return updated;
}

export async function clearPaidBillsFromLedger(): Promise<Bill[]> {
  const existing = await loadBills();
  const updated = existing.filter((item) => !item.paid);
  await saveBills(updated);
  return updated;
}

export function findDuplicateBill(
  bills: Bill[],
  candidate: Bill,
): Bill | undefined {
  const cMerchant = candidate.merchant.trim().toLowerCase();
  // Never falsely block quick voice entries or self-entered daily items with the same amount
  if (cMerchant === "voice entry" || cMerchant === "self entered") {
    return undefined;
  }
  const cItem = candidate.item.trim().toLowerCase();
  const cAmount = Number(candidate.amount);
  const cDue = candidate.dueDate ?? null;

  return bills.find(
    (b) =>
      b.merchant.trim().toLowerCase() === cMerchant &&
      b.item.trim().toLowerCase() === cItem &&
      Number(b.amount) === cAmount &&
      (b.dueDate ?? null) === cDue,
  );
}

export interface CategoryBreakdownItem {
  category: BillCategory;
  total: number;
  count: number;
}

export function computeCategoryBreakdown(
  bills: Bill[],
): CategoryBreakdownItem[] {
  const map = new Map<BillCategory, { total: number; count: number }>();

  for (const bill of bills) {
    const current = map.get(bill.category) ?? { total: 0, count: 0 };
    const amount = Number.isFinite(Number(bill.amount)) ? Number(bill.amount) : 0;
    map.set(bill.category, {
      total: current.total + amount,
      count: current.count + 1,
    });
  }

  return Array.from(map.entries())
    .map(([category, stats]) => ({
      category,
      total: stats.total,
      count: stats.count,
    }))
    .sort((a, b) => b.total - a.total);
}

export function estimateAvoidedFee(bill: Bill): number {
  if (!bill.latePenalty) return 0;
  const pctMatch = bill.latePenalty.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct)) {
      return Math.round((bill.amount * pct) / 100);
    }
  }
  const rsMatch = bill.latePenalty.match(/(?:Rs\.?|₹)\s*([\d,]+)/i);
  if (rsMatch) {
    const flat = Number(rsMatch[1].replace(/,/g, ""));
    if (Number.isFinite(flat)) return flat;
  }
  return Math.round(bill.amount * 0.05);
}

export function computeLateFeeRisk(bills: Bill[]): {
  atRiskAmount: number;
  atRiskCount: number;
} {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  let atRiskAmount = 0;
  let atRiskCount = 0;

  for (const bill of bills) {
    if (bill.paid || !bill.dueDate) continue;
    const due = new Date(`${bill.dueDate}T00:00:00`);
    if (Number.isNaN(due.getTime())) continue;
    const diffDays = Math.ceil((due.getTime() - now.getTime()) / 86_400_000);
    if (diffDays <= 3) {
      atRiskCount += 1;
      atRiskAmount += estimateAvoidedFee(bill) || Math.round(bill.amount * 0.05);
    }
  }

  return { atRiskAmount, atRiskCount };
}

export function computeCategorySpikeCallout(
  breakdown: CategoryBreakdownItem[],
  totalAmount: number,
): string | null {
  if (breakdown.length === 0 || totalAmount <= 0) return null;
  const top = breakdown[0];
  const pct = Math.round((top.total / totalAmount) * 100);
  return `${top.category} makes up ${pct}% of your ₹${totalAmount.toLocaleString("en-IN")} total.`;
}
