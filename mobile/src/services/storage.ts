import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BillAnalysis, SavedBill } from "../types/bill";

const STORAGE_KEY = "@kagazsaathi/saved_bills_v1";

export async function loadSavedBills(): Promise<SavedBill[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SavedBill[];
    return Array.isArray(parsed) ? sortBillsByDueDate(parsed) : [];
  } catch {
    return [];
  }
}

export function sortBillsByDueDate(bills: SavedBill[]): SavedBill[] {
  return [...bills].sort((a, b) => {
    if (a.paid !== b.paid) return a.paid ? 1 : -1;
    return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
  });
}

export async function saveBillReminder(
  bill: BillAnalysis,
  notificationId?: string | null,
): Promise<SavedBill[]> {
  const existing = await loadSavedBills();
  const id = `${bill.issuer}-${bill.consumerNo ?? "bill"}-${bill.dueDate}`;
  const nextBill: SavedBill = {
    ...bill,
    id,
    paid: false,
    savedAt: new Date().toISOString(),
    notificationId: notificationId ?? null,
  };

  const filtered = existing.filter((item) => item.id !== id);
  const updated = sortBillsByDueDate([nextBill, ...filtered]);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export async function toggleBillPaid(id: string): Promise<SavedBill[]> {
  const existing = await loadSavedBills();
  const updated = sortBillsByDueDate(
    existing.map((bill) =>
      bill.id === id ? { ...bill, paid: !bill.paid } : bill,
    ),
  );
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function estimateLateFeeAvoided(bill: BillAnalysis): number {
  const pctMatch = bill.latePenalty.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct)) {
      return Math.round((bill.totalPayable * pct) / 100);
    }
  }
  const rsMatch = bill.latePenalty.match(/(?:Rs\.?|₹)\s*([\d,]+)/i);
  if (rsMatch) {
    const flat = Number(rsMatch[1].replace(/,/g, ""));
    if (Number.isFinite(flat)) return flat;
  }
  return Math.round(bill.totalPayable * 0.05);
}
