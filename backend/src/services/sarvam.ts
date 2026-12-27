import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  BILL_CATEGORIES,
  type Bill,
  type BillCategory,
  type SampleId,
  type SupportedLanguage,
} from "../types.js";

const SARVAM_BASE_URL = "https://api.sarvam.ai";
const OCR_TIMEOUT_MS = 15_000;
const API_TIMEOUT_MS = 10_000;

export const SAMPLE_BILLS: Record<SampleId, Omit<Bill, "id">> = {
  electricity: {
    merchant: "UP Electricity Board",
    item: "Electricity Bill",
    category: "Utility",
    amount: 4200,
    previousArrears: 1200,
    currentCharges: 3000,
    dueDate: "2027-01-05",
    latePenalty: "5% late surcharge",
    hindiLine:
      "UP Electricity Board ka bijli bill 4,200 rupaye hai, jisme 1,200 pichla bakaya aur 3,000 is mahine ka charge hai. Aakhiri tarikh 5 January hai, nahi to 5% late surcharge lagega.",
  },
  grocery: {
    merchant: "BigBasket",
    item: "Monthly Groceries",
    category: "Grocery",
    amount: 1250,
    previousArrears: null,
    currentCharges: 1250,
    dueDate: null,
    latePenalty: null,
    hindiLine:
      "BigBasket se monthly groceries ka total bill 1,250 rupaye hai.",
  },
  pharmacy: {
    merchant: "Apollo Pharmacy",
    item: "Medicines & Supplements",
    category: "Medical",
    amount: 680,
    previousArrears: null,
    currentCharges: 680,
    dueDate: null,
    latePenalty: null,
    hindiLine:
      "Apollo Pharmacy se medicines aur supplements ka total bill 680 rupaye hai.",
  },
};

export const BillLlmSchema = z.object({
  id: z.string().trim().min(1).optional(),
  merchant: z.string().trim().min(1),
  item: z.string().trim().min(1),
  category: z.string().trim(),
  amount: z.preprocess(
    (val) => {
      if (typeof val === "number") return val;
      if (typeof val === "string") {
        const n = Number(val.replace(/[^\d.-]/g, ""));
        return Number.isFinite(n) ? n : NaN;
      }
      return NaN;
    },
    z.number().finite().nonnegative(),
  ),
  previousArrears: z
    .preprocess((val) => toNumberOrNull(val), z.number().finite().nullable())
    .optional(),
  currentCharges: z
    .preprocess((val) => toNumberOrNull(val), z.number().finite().nullable())
    .optional(),
  dueDate: z.string().nullable().optional(),
  latePenalty: z.string().nullable().optional(),
  hindiLine: z.string().trim().min(1),
});

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function isSampleId(value: unknown): value is SampleId {
  return (
    value === "electricity" || value === "grocery" || value === "pharmacy"
  );
}

export function getSampleBill(sampleId: SampleId): Bill {
  return {
    id: `${sampleId}-${randomUUID().slice(0, 8)}`,
    ...SAMPLE_BILLS[sampleId],
  };
}

function getApiKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) {
    throw new Error("SARVAM_API_KEY is not configured in backend/.env");
  }
  return key;
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeCategory(value: unknown): BillCategory {
  if (typeof value === "string") {
    const matched = BILL_CATEGORIES.find(
      (cat) => cat.toLowerCase() === value.trim().toLowerCase(),
    );
    if (matched) return matched;
  }
  return "Other";
}

function normalizeDueDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export function parseBillJsonWithZod(raw: string, fallback: Bill): Bill {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const jsonObj = JSON.parse(cleaned) as unknown;
  const validated = BillLlmSchema.parse(jsonObj);

  return {
    id: validated.id || `bill-${randomUUID().slice(0, 8)}`,
    merchant: validated.merchant || fallback.merchant,
    item: validated.item || fallback.item,
    category: normalizeCategory(validated.category),
    amount: validated.amount > 0 ? validated.amount : fallback.amount,
    previousArrears: validated.previousArrears ?? null,
    currentCharges: validated.currentCharges ?? null,
    dueDate: normalizeDueDate(validated.dueDate),
    latePenalty:
      validated.latePenalty &&
      validated.latePenalty.trim() &&
      validated.latePenalty.trim().toLowerCase() !== "null"
        ? validated.latePenalty.trim()
        : null,
    hindiLine: validated.hindiLine || fallback.hindiLine,
  };
}

/**
 * Extracts text from an uploaded image or PDF via Sarvam Document AI.
 */
export async function extractDocumentText(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<string> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "SARVAM_API_KEY is not configured in backend/.env. Add your key or use a Sample Bill button.",
    );
  }

  const form = new FormData();
  const blob = new Blob([new Uint8Array(fileBuffer)], {
    type: mimeType || "application/octet-stream",
  });
  form.append("file", blob, filename || "bill.jpg");
  form.append("output_format", "markdown");

  const response = await fetchWithTimeout(
    `${SARVAM_BASE_URL}/doc-ai/v1/job/parse`,
    {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: form,
    },
    OCR_TIMEOUT_MS,
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `Sarvam Document AI OCR failed (${response.status}): ${errText || response.statusText}`,
    );
  }

  const payload = (await response.json()) as Record<string, unknown>;
  const extracted =
    (typeof payload.text === "string" && payload.text) ||
    (typeof payload.markdown === "string" && payload.markdown) ||
    (typeof payload.content === "string" && payload.content) ||
    "";

  if (!extracted.trim()) {
    throw new Error(
      "Sarvam Document AI could not extract readable text from this file. Please try a clearer image or PDF.",
    );
  }

  return extracted.trim();
}

export function buildFallbackAnalysis(rawText: string): Bill {
  const lower = rawText.toLowerCase();
  const arrearsMatch = rawText.match(
    /Previous\s*Arrears[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const currentMatch = rawText.match(
    /Current\s*Charges[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const totalMatch = rawText.match(
    /(?:Total\s*(?:Payable|Amount|Due)|Grand\s*Total|Amount\s*Paid|Total)[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const dueMatch = rawText.match(
    /Due\s*Date[:\s]*(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})/i,
  );

  const previousArrears = arrearsMatch ? toNumberOrNull(arrearsMatch[1]) : null;
  const currentCharges = currentMatch ? toNumberOrNull(currentMatch[1]) : null;
  const amount = totalMatch ? (toNumberOrNull(totalMatch[1]) ?? 0) : 0;

  let dueDate: string | null = null;
  if (dueMatch) {
    const rawDate = dueMatch[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      dueDate = rawDate;
    } else {
      const parts = rawDate.split(/[-/]/);
      if (parts.length === 3) {
        dueDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }
  }

  let category: BillCategory = "Other";
  if (
    lower.includes("electricity") ||
    lower.includes("water") ||
    lower.includes("gas")
  ) {
    category = "Utility";
  } else if (
    lower.includes("grocery") ||
    lower.includes("bigbasket") ||
    lower.includes("blinkit")
  ) {
    category = "Grocery";
  } else if (
    lower.includes("pharmacy") ||
    lower.includes("medicine") ||
    lower.includes("hospital")
  ) {
    category = "Medical";
  } else if (lower.includes("rent")) {
    category = "Rent";
  } else if (
    lower.includes("amazon") ||
    lower.includes("flipkart") ||
    lower.includes("order")
  ) {
    category = "Shopping";
  }

  const firstLine =
    rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 2) ?? "Merchant";

  const merchant = firstLine.slice(0, 60);
  const item =
    category === "Utility"
      ? "Utility Bill"
      : category === "Grocery"
        ? "Groceries"
        : category === "Medical"
          ? "Medicines"
          : "Bill / Receipt";

  const formattedAmount = amount.toLocaleString("en-IN");
  const dueNote = dueDate ? ` Aakhiri tarikh ${dueDate} hai.` : "";
  const hindiLine = `${merchant} ka ${item} ${formattedAmount} rupaye ka hai.${dueNote}`;

  return {
    id: `bill-${randomUUID().slice(0, 8)}`,
    merchant,
    item,
    category,
    amount,
    previousArrears,
    currentCharges,
    dueDate,
    latePenalty:
      lower.includes("late") || lower.includes("surcharge")
        ? "Late fee applies after due date"
        : null,
    hindiLine,
  };
}

/**
 * Uses Sarvam 105B to parse raw bill/receipt text into strict Zod-validated JSON
 * with a plain-language Hindi/Hinglish explanation.
 */
export async function analyzeBillWithSarvam105B(
  rawText: string,
): Promise<{ bill: Bill; usedFallback: boolean }> {
  const fallback = buildFallbackAnalysis(rawText);
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return { bill: fallback, usedFallback: true };
  }

  const systemPrompt = `You are KagazSaathi, an assistant that turns English bills, UPI receipts, order summaries, and notices into strict structured JSON and simple Hindi/Hinglish explanations for Indian families.
Return STRICT JSON ONLY with no markdown fences and no extra commentary.
Required JSON schema:
{
  "id": "string",
  "merchant": "string (where: company, store, or utility name)",
  "item": "string (what product or service)",
  "category": "Utility | Grocery | Medical | Shopping | Rent | Other",
  "amount": number,
  "previousArrears": number | null,
  "currentCharges": number | null,
  "dueDate": "YYYY-MM-DD | null",
  "latePenalty": "string | null",
  "hindiLine": "Natural 1-2 sentence Hinglish/Hindi explanation covering merchant, item, amount, due date, and late fee if any."
}`;

  try {
    const response = await fetchWithTimeout(
      `${SARVAM_BASE_URL}/v2/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          model: "sarvam-105b",
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: `Analyze this bill/receipt/notice:\n\n${rawText}`,
            },
          ],
          temperature: 0.2,
          max_tokens: 700,
        }),
      },
      API_TIMEOUT_MS,
    );

    if (!response.ok) {
      return { bill: fallback, usedFallback: true };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return { bill: fallback, usedFallback: true };
    }

    const bill = parseBillJsonWithZod(content, fallback);
    return { bill, usedFallback: false };
  } catch {
    return { bill: fallback, usedFallback: true };
  }
}

/**
 * Translates Hindi/Hinglish text into the requested Indian language using Sarvam Mayura.
 * Gracefully degrades to the original Hindi text with translationFallback: true on failure.
 */
export async function translateSummaryWithMayura(
  text: string,
  targetLanguage: SupportedLanguage,
): Promise<{ text: string; translationFallback: boolean }> {
  if (targetLanguage === "hi-IN") {
    return { text, translationFallback: false };
  }

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return { text, translationFallback: true };
  }

  try {
    const response = await fetchWithTimeout(
      `${SARVAM_BASE_URL}/translate`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          input: text.slice(0, 1000),
          source_language_code: "hi-IN",
          target_language_code: targetLanguage,
          model: "mayura:v1",
          mode: "colloquial",
        }),
      },
      API_TIMEOUT_MS,
    );

    if (!response.ok) {
      return { text, translationFallback: true };
    }

    const data = (await response.json()) as { translated_text?: string };
    const translated = data.translated_text?.trim();
    if (!translated) {
      return { text, translationFallback: true };
    }
    return { text: translated, translationFallback: false };
  } catch {
    return { text, translationFallback: true };
  }
}

function estimateLateFeeRs(bill: Bill): number {
  if (!bill.latePenalty) return 0;
  const pct = bill.latePenalty.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) {
    const rate = Number(pct[1]);
    if (Number.isFinite(rate)) return Math.round((bill.amount * rate) / 100);
  }
  const flat = bill.latePenalty.match(/(?:Rs\.?|₹)\s*([\d,]+)/i);
  if (flat) {
    const val = Number(flat[1].replace(/,/g, ""));
    if (Number.isFinite(val)) return val;
  }
  return Math.round(bill.amount * 0.05);
}

/**
 * Builds an exact pure-TypeScript actionable expense summary in natural Hindi/Hinglish,
 * mentioning total spent, items/merchants, soonest due date, and late fee saved.
 */
export function buildExpenseSummary(bills: Bill[]): {
  totalAmount: number;
  count: number;
  summaryText: string;
} {
  const validBills = Array.isArray(bills) ? bills : [];
  const count = validBills.length;

  if (count === 0) {
    return {
      totalAmount: 0,
      count: 0,
      summaryText:
        "Abhi koi bill add nahi hua hai. Shuru karne ke liye bill upload karein.",
    };
  }

  const totalAmount = validBills.reduce((sum, bill) => {
    const amt = Number(bill.amount);
    return sum + (Number.isFinite(amt) ? amt : 0);
  }, 0);

  const formattedTotal = totalAmount.toLocaleString("en-IN");
  const billWord = count === 1 ? "bill" : "bills";

  const topBills = validBills.slice(0, 4).map((bill) => {
    const amt = Number.isFinite(Number(bill.amount))
      ? Number(bill.amount).toLocaleString("en-IN")
      : "0";
    const merchant = bill.merchant?.trim() || "Merchant";
    const item = bill.item?.trim() || "bill";
    return `${merchant} ka ${item} ${amt} rupaye`;
  });

  let breakdown = "";
  if (topBills.length === 1) {
    breakdown = `Isme ${topBills[0]} shamil hai.`;
  } else {
    const last = topBills[topBills.length - 1];
    const init = topBills.slice(0, -1).join(", ");
    const remaining = count - topBills.length;
    breakdown =
      remaining > 0
        ? `Isme ${init}, ${last}, aur ${remaining} aur bills shamil hain.`
        : `Isme ${init}, aur ${last} shamil hain.`;
  }

  const dueBills = validBills
    .filter((b) => typeof b.dueDate === "string" && b.dueDate.trim().length > 0)
    .sort(
      (a, b) =>
        new Date(a.dueDate as string).getTime() -
        new Date(b.dueDate as string).getTime(),
    );

  let actionLine = "";
  if (dueBills.length > 0) {
    const soonest = dueBills[0];
    const fee = estimateLateFeeRs(soonest);
    actionLine =
      fee > 0
        ? ` Sabse pehle ${soonest.merchant} ka bill ${soonest.dueDate} tak bhar dein, taaki ${fee.toLocaleString("en-IN")} rupaye late fee bach sake.`
        : ` Sabse pehle ${soonest.merchant} ka bill ${soonest.dueDate} tak bhar dein.`;
  }

  return {
    totalAmount,
    count,
    summaryText: `Aapka total kharcha ${formattedTotal} rupaye hai, ${count} ${billWord} mein. ${breakdown}${actionLine}`,
  };
}

/**
 * Streams MP3 speech from Sarvam Bulbul v4 Flash with timeout protection.
 */
export async function streamSpeechWithBulbul(
  text: string,
  lang: SupportedLanguage,
  speaker: string,
  pace = 0.98,
): Promise<Response> {
  const apiKey = getApiKey();
  const safePace = Math.min(2.0, Math.max(0.5, Number.isFinite(pace) ? pace : 0.98));

  return fetchWithTimeout(
    `${SARVAM_BASE_URL}/text-to-speech/stream`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text,
        target_language_code: lang,
        model: "bulbul:v4-flash",
        speaker,
        output_audio_codec: "mp3",
        pace: safePace,
      }),
    },
    API_TIMEOUT_MS,
  );
}
