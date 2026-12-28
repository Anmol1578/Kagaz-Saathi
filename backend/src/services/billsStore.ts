import { PrismaClient, type UserBill } from "@prisma/client";
import type { Bill, BillCategory } from "../types.js";

let prismaInstance: PrismaClient | null = null;

function getPrisma(): PrismaClient {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("DATABASE_URL is not configured in backend/.env.");
  }
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}

export interface StoredBill extends Bill {
  customCategory?: string;
  billType?: string;
  targetLanguage?: Bill["hindiLine"] extends string ? string : never;
  extractedText?: string;
  pipelineMode?: string;
  addedAt?: string;
  paid?: boolean;
  reminderAt?: string | null;
  notificationId?: string | null;
}

function rowToBill(row: UserBill): StoredBill {
  return {
    id: row.billId,
    merchant: row.merchant,
    item: row.item,
    category: row.category as BillCategory,
    amount: row.amount,
    previousArrears: row.previousArrears,
    currentCharges: row.currentCharges,
    dueDate: row.dueDate,
    latePenalty: row.latePenalty,
    hindiLine: row.hindiLine,
    ...(row.customCategory ? { customCategory: row.customCategory } : {}),
    ...(row.billType ? { billType: row.billType } : {}),
    ...(row.targetLanguage ? { targetLanguage: row.targetLanguage } : {}),
    ...(row.extractedText ? { extractedText: row.extractedText } : {}),
    ...(row.pipelineMode ? { pipelineMode: row.pipelineMode } : {}),
    addedAt: row.addedAt,
    paid: row.paid,
    reminderAt: row.reminderAt,
    notificationId: row.notificationId,
  };
}

export async function getUserBills(userId: string): Promise<StoredBill[]> {
  const prisma = getPrisma();
  const rows = await prisma.userBill.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(rowToBill);
}

export async function saveUserBills(
  userId: string,
  bills: StoredBill[],
): Promise<StoredBill[]> {
  const prisma = getPrisma();
  const rawBills = Array.isArray(bills) ? bills : [];
  const seenIds = new Set<string>();
  const cleanBills = rawBills.filter((bill) => {
    const id = typeof bill?.id === "string" ? bill.id.trim() : "";
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  await prisma.$transaction(async (tx) => {
    await tx.userBill.deleteMany({ where: { userId } });

    if (cleanBills.length > 0) {
      await tx.userBill.createMany({
        data: cleanBills.map((bill) => ({
          userId,
          billId: bill.id,
          merchant: bill.merchant,
          item: bill.item,
          category: bill.category,
          customCategory: bill.customCategory ?? null,
          billType: bill.billType ?? null,
          amount: bill.amount,
          previousArrears: bill.previousArrears ?? null,
          currentCharges: bill.currentCharges ?? null,
          dueDate: bill.dueDate ?? null,
          latePenalty: bill.latePenalty ?? null,
          hindiLine: bill.hindiLine,
          targetLanguage: bill.targetLanguage ?? null,
          extractedText: bill.extractedText ?? null,
          pipelineMode: bill.pipelineMode ?? null,
          addedAt: bill.addedAt ?? new Date().toISOString(),
          paid: Boolean(bill.paid),
          reminderAt: bill.reminderAt ?? null,
          notificationId: bill.notificationId ?? null,
        })),
      });
    }
  });

  return cleanBills;
}
