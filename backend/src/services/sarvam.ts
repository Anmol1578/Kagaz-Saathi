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
const OCR_TIMEOUT_MS = 25_000;
const LLM_TIMEOUT_MS = 20_000;
const API_TIMEOUT_MS = 12_000;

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

function collectReadableText(node: unknown, out: string[], depth = 0): void {
  if (depth > 8 || node == null) return;
  if (typeof node === "string") {
    const trimmed = node.trim();
    if (trimmed.length > 0) out.push(trimmed);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectReadableText(item, out, depth + 1);
    }
    return;
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const priorityKeys = [
      "text",
      "md",
      "markdown",
      "content",
      "value",
      "lines",
      "blocks",
      "elements",
      "pages",
      "results",
      "data",
      "output",
    ];
    let matchedPriority = false;
    for (const key of priorityKeys) {
      if (key in obj) {
        matchedPriority = true;
        collectReadableText(obj[key], out, depth + 1);
      }
    }
    if (!matchedPriority) {
      for (const [k, v] of Object.entries(obj)) {
        if (
          /^(job_id|run_id|request_id|id|status|type|label|tag|bbox|box|coordinates|confidence|width|height|page_num|page_number|reading_order|order|url|error|code|created_at|updated_at)$/i.test(
            k,
          )
        ) {
          continue;
        }
        collectReadableText(v, out, depth + 1);
      }
    }
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extracts text from an uploaded image or PDF via Sarvam Document AI v1 (async job flow).
 * Submits POST /doc-ai/v1/job/parse, polls /status until completed, then fetches /results.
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
  form.append("language", "en-IN");
  form.append("output_format", "md");

  let submitRes: Response;
  try {
    submitRes = await fetchWithTimeout(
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
  } catch (err) {
    const detail =
      err instanceof Error
        ? (err.cause instanceof Error ? err.cause.message : err.message)
        : String(err);
    throw new Error(
      `Could not reach Sarvam Document AI (${detail}). Check your internet connection or try again.`,
    );
  }

  if (!submitRes.ok) {
    const errText = await submitRes.text().catch(() => "");
    throw new Error(
      `Sarvam Document AI OCR failed (${submitRes.status}): ${errText || submitRes.statusText}`,
    );
  }

  const payload = (await submitRes.json()) as Record<string, unknown>;

  // Direct inline response (if returned synchronously)
  const inlineDirect =
    (typeof payload.md === "string" && payload.md) ||
    (typeof payload.text === "string" && payload.text) ||
    (typeof payload.markdown === "string" && payload.markdown) ||
    (typeof payload.content === "string" && payload.content) ||
    "";
  if (inlineDirect.trim()) {
    return inlineDirect.trim();
  }

  // Standard async job flow: poll /status -> fetch /results
  const jobId =
    typeof payload.job_id === "string" ? payload.job_id.trim() : "";
  if (!jobId) {
    const chunks: string[] = [];
    collectReadableText(payload, chunks);
    const joined = chunks.join("\n").trim();
    if (joined) return joined;
    throw new Error(
      "Sarvam Document AI did not return a job_id or readable text. Please try a clearer image or PDF.",
    );
  }

  const maxAttempts = 28; // ~33s max polling
  let finalStatus = String(payload.status ?? "pending").toLowerCase();

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (finalStatus === "completed" || finalStatus === "partially_completed") {
      break;
    }
    if (finalStatus === "failed" || finalStatus === "rejected") {
      throw new Error(
        `Sarvam Document AI job ${finalStatus}. Please try a clearer image or PDF.`,
      );
    }

    await sleepMs(1200);

    try {
      const statusRes = await fetchWithTimeout(
        `${SARVAM_BASE_URL}/doc-ai/v1/job/${encodeURIComponent(jobId)}/status`,
        {
          method: "GET",
          headers: { "api-subscription-key": apiKey },
        },
        API_TIMEOUT_MS,
      );

      if (!statusRes.ok) {
        continue;
      }
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      finalStatus = String(statusJson.status ?? "").toLowerCase();
    } catch {
      // Transient network hiccup while polling — retry on next tick
      continue;
    }
  }

  if (finalStatus !== "completed" && finalStatus !== "partially_completed") {
    throw new Error(
      `Sarvam Document AI timed out while reading this file (status: ${finalStatus || "pending"}). Please try again.`,
    );
  }

  let resultsRes: Response;
  try {
    resultsRes = await fetchWithTimeout(
      `${SARVAM_BASE_URL}/doc-ai/v1/job/${encodeURIComponent(jobId)}/results`,
      {
        method: "GET",
        headers: { "api-subscription-key": apiKey },
      },
      OCR_TIMEOUT_MS,
    );
  } catch (err) {
    const detail =
      err instanceof Error
        ? (err.cause instanceof Error ? err.cause.message : err.message)
        : String(err);
    throw new Error(
      `Could not download OCR results from Sarvam (${detail}). Please retry.`,
    );
  }

  if (!resultsRes.ok) {
    const errText = await resultsRes.text().catch(() => "");
    throw new Error(
      `Sarvam Document AI results fetch failed (${resultsRes.status}): ${errText || resultsRes.statusText}`,
    );
  }

  const resultsJson = (await resultsRes.json()) as unknown;
  const chunks: string[] = [];
  collectReadableText(resultsJson, chunks);
  const extracted = chunks.join("\n").trim();

  if (!extracted) {
    throw new Error(
      "Sarvam Document AI could not extract readable text from this file. Please try a clearer image or PDF.",
    );
  }

  console.log(
    `[OCR] Extracted ${extracted.length} chars from ${filename}. Preview:`,
    extracted.slice(0, 260).replace(/\s+/g, " "),
  );

  return extracted;
}

function extractBestAmount(cleanText: string): number {
  const toMoney = (raw: string): number => {
    const num = Number(raw.replace(/,/g, ""));
    return Number.isFinite(num) && num > 0 && num < 10_000_000 ? num : 0;
  };

  // Tier 1: Explicit final total labels (utility bills, invoices, receipts, UPI, orders)
  const labelPattern =
    /(?:grand\s*total|net\s*(?:total|payable|amount)|invoice\s*total|bill\s*(?:total|amount)|final\s*(?:total|amount)|total\s*(?:payable|amount|due|bill|paid|value)|amount\s*(?:payable|due|paid)|balance\s*due|paid\s*amount|you\s*paid|order\s*total|\btotal\b)[^\d\n]{0,18}(?:\n[^\d]{0,12})?(?:rs\.?|inr|₹|रु\.?)?\s*([\d,]+(?:\.\d{1,2})?)/gi;

  const labelCandidates: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = labelPattern.exec(cleanText)) !== null) {
    const startIdx = match.index;
    const prefix = cleanText.slice(Math.max(0, startIdx - 5), startIdx).toLowerCase();
    // Skip "subtotal" / "sub total" / "sub-total"
    if (prefix.endsWith("sub") || prefix.endsWith("sub ") || prefix.endsWith("sub-")) {
      continue;
    }
    const val = toMoney(match[1]);
    if (val > 0) labelCandidates.push(val);
  }
  if (labelCandidates.length > 0) {
    // On bills/receipts, final payable total is usually the last or largest total label
    return Math.max(...labelCandidates);
  }

  // Tier 2: Largest explicit currency value (₹, Rs., INR, or suffixed rs/rupees/rupaye)
  const prefixCurrency = [
    ...cleanText.matchAll(/(?:₹|rs\.?|inr|रु\.?)\s*([\d,]+(?:\.\d{1,2})?)/gi),
  ]
    .map((m) => toMoney(m[1]))
    .filter((n) => n > 0);
  if (prefixCurrency.length > 0) {
    return Math.max(...prefixCurrency);
  }

  const suffixCurrency = [
    ...cleanText.matchAll(
      /\b([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|rupees?|rupaye|inr|\/-)\b/gi,
    ),
  ]
    .map((m) => toMoney(m[1]))
    .filter((n) => n > 0);
  if (suffixCurrency.length > 0) {
    return Math.max(...suffixCurrency);
  }

  // Tier 3: Largest standalone decimal money amount (e.g. 4,303.46 when OCR dropped ₹)
  const decimalMoney = [
    ...cleanText.matchAll(/(?<!\d)(\d{1,3}(?:,\d{2,3})*\.\d{2}|\d{1,7}\.\d{2})(?!\d)/g),
  ]
    .map((m) => toMoney(m[1]))
    .filter((n) => n > 0);
  if (decimalMoney.length > 0) {
    return Math.max(...decimalMoney);
  }

  return 0;
}

export function buildFallbackAnalysis(rawText: string): Bill {
  // Normalize markdown formatting (bold **, table pipes |, headers #) so regexes match cleanly
  const cleanText = rawText
    .replace(/\*\*/g, "")
    .replace(/__+/g, "")
    .replace(/\|/g, " ")
    .replace(/^#+\s*/gm, "")
    .replace(/[ \t]+/g, " ");

  const lower = cleanText.toLowerCase();
  const arrearsMatch = cleanText.match(
    /Previous\s*Arrears[:\s-]*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d+)?)/i,
  );
  const currentMatch = cleanText.match(
    /Current\s*Charges[:\s-]*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d+)?)/i,
  );

  const amount = extractBestAmount(cleanText);

  const dueMatch = cleanText.match(
    /Due\s*Date[:\s-]*(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})/i,
  );

  const previousArrears = arrearsMatch ? toNumberOrNull(arrearsMatch[1]) : null;
  const currentCharges = currentMatch ? toNumberOrNull(currentMatch[1]) : null;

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
    lower.includes("blinkit") ||
    lower.includes("bistro") ||
    lower.includes("restaurant") ||
    lower.includes("cafe") ||
    lower.includes("dosa") ||
    lower.includes("biryani") ||
    lower.includes("food")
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
    cleanText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 2 && !/^[\d\s:/.+-]+$/.test(line)) ??
    "Merchant";

  const merchant = firstLine.slice(0, 60);
  const item =
    category === "Utility"
      ? "Utility Bill"
      : category === "Grocery"
        ? "Food / Groceries"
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
          max_tokens: 1500,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.warn(
        `[ANALYZE] sarvam-105b failed (${response.status}): ${errBody.slice(0, 300)}`,
      );
      return { bill: fallback, usedFallback: true };
    }

    const data = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string; reasoning_content?: string };
      }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      console.warn(
        `[ANALYZE] sarvam-105b empty content (finish_reason=${data.choices?.[0]?.finish_reason}): ${JSON.stringify(data.choices?.[0]?.message).slice(0, 400)}`,
      );
      return { bill: fallback, usedFallback: true };
    }

    const bill = parseBillJsonWithZod(content, fallback);
    console.log("[ANALYZE] Source: sarvam-105b");
    return { bill, usedFallback: false };
  } catch (err) {
    console.warn(
      `[ANALYZE] sarvam-105b error, using fallback: ${err instanceof Error ? err.message : String(err)}`,
    );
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
          source_language_code: "auto",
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

function formatSpokenDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "long" });
}

/**
 * Generates a fresh, natural, non-repetitive spoken Hindi/Hinglish expense summary.
 * Rotates across 4 conversational fallback templates and uses Sarvam 105B (high temperature)
 * when SARVAM_API_KEY is available so every click feels alive and distinct.
 */
export async function buildDynamicExpenseSummaryWithSarvam(
  bills: Bill[],
  variantIndex = 0,
  previousSummary?: string,
): Promise<{
  totalAmount: number;
  count: number;
  summaryText: string;
}> {
  const validBills = Array.isArray(bills) ? bills : [];
  const count = validBills.length;

  if (count === 0) {
    const emptyVariants = [
      "Abhi koi bill add nahi hua hai. Shuru karne ke liye apna pehla bill upload karein.",
      "Aapka ledger abhi khali hai. Ek photo ya PDF upload karein, main turant samjha dungi.",
      "Koi bill record nahi mila. Sample month load karke ya bill scan karke dekhein.",
    ];
    return {
      totalAmount: 0,
      count: 0,
      summaryText: emptyVariants[Math.abs(variantIndex) % emptyVariants.length],
    };
  }

  const getAmt = (b: Bill) => (Number.isFinite(Number(b.amount)) ? Number(b.amount) : 0);
  const totalAmount = validBills.reduce((sum, b) => sum + getAmt(b), 0);
  const formattedTotal = totalAmount.toLocaleString("en-IN");
  const billWord = count === 1 ? "bill" : "bills";

  const sortedDesc = [...validBills].sort((a, b) => getAmt(b) - getAmt(a));
  const highest = sortedDesc[0];
  const lowest = sortedDesc[sortedDesc.length - 1];
  const others = sortedDesc.slice(1);

  const dueBills = validBills
    .filter((b) => typeof b.dueDate === "string" && b.dueDate.trim().length > 0)
    .sort(
      (a, b) =>
        new Date(a.dueDate as string).getTime() -
        new Date(b.dueDate as string).getTime(),
    );
  const soonest = dueBills[0] ?? null;
  const soonestFee = soonest ? estimateLateFeeRs(soonest) : 0;
  const soonestSpoken = soonest?.dueDate ? formatSpokenDate(soonest.dueDate) : "";

  const shortItem = (b: Bill) => {
    const rawMerchant = b.merchant?.trim() || "";
    const itemName = b.item?.trim() || "";
    const isGenericSource =
      !rawMerchant ||
      /^(voice entry|manual entry|scheduled reminder)$/i.test(rawMerchant);

    let label: string;
    if (isGenericSource) {
      label = itemName || rawMerchant || "expense";
    } else if (itemName && itemName.toLowerCase() !== rawMerchant.toLowerCase()) {
      label = `${rawMerchant} (${itemName})`;
    } else {
      label = rawMerchant;
    }
    return `${label} ${getAmt(b).toLocaleString("en-IN")} rupees`;
  };

  const joinNaturally = (items: string[]): string => {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} aur ${items[1]}`;
    return `${items.slice(0, -1).join(", ")}, aur ${items[items.length - 1]}`;
  };

  const fullList = joinNaturally(sortedDesc.map(shortItem));

  const dueLine = soonest
    ? soonestFee > 0
      ? `Sabse pehle ${soonest.merchant} ka bill ${soonestSpoken} tak bhar dein, warna ${soonestFee.toLocaleString("en-IN")} rupees late fee lag sakti hai.`
      : `Dhyaan rakhein, ${soonest.merchant} ki due date ${soonestSpoken} hai.`
    : "Abhi kisi bill par immediate due date nahi dikh rahi.";

  const templates: string[] = [
    // Style 0: Warm quick overview
    `Namaste! Abhi aapke ${count} ${billWord} ka kul kharcha ${formattedTotal} rupees bana hai. Isme ${fullList} shamil hain. ${dueLine}`,
    // Style 1: Priority / savings-first coach
    soonest
      ? `Pehle zaroori update — ${soonest.merchant} ka bill ${soonestSpoken} ko due hai${soonestFee > 0 ? `, time par pay karne se ${soonestFee.toLocaleString("en-IN")} rupees bachte hain` : ""}. Kul milakar ${count} ${billWord} mein aapka total ${formattedTotal} rupees hai: ${fullList}.`
      : `Aapke paas abhi ${count} ${billWord} hain jinka total ${formattedTotal} rupees hai. Sabse bada kharcha ${highest.merchant} ka ${getAmt(highest).toLocaleString("en-IN")} rupees hai, aur sabse chhota ${lowest.merchant} ka ${getAmt(lowest).toLocaleString("en-IN")} rupees.`,
    // Style 2: Top spend insight
    `Chaliye aapke kharche par ek nazar daalte hain. Total ${formattedTotal} rupees mein sabse zyada ${highest.merchant} (${getAmt(highest).toLocaleString("en-IN")} rupees) ka bill hai.${others.length > 0 ? ` Baaqi bills mein ${joinNaturally(others.map(shortItem))} hain.` : ""} ${dueLine}`,
    // Style 3: Calm friendly recap
    `Ek chhota recap: ${count} ${billWord} mila kar aapko ${formattedTotal} rupees ka hisaab rakhna hai — ${fullList}. ${soonest ? `${soonest.merchant} ko ${soonestSpoken} se pehle clear kar lena smart rahega.` : "Sabhi bills abhi flexible date ke hain."}`,
    // Style 4: Morning briefing / crisp anchor
    `Aaj ka bill briefing: kul ${count} ${billWord} pending hain aur total ${formattedTotal} rupees banta hai. List mein ${fullList} shamil hain. ${dueLine}`,
    // Style 5: Smart CA / budget advisor
    `Hisaab bilkul clear hai — ${count} ${billWord} par aapka total ${formattedTotal} rupees hai, jisme ${shortItem(highest)} sabse bada hissa hai.${others.length > 0 ? ` Saath hi ${others.map(shortItem).join(", ")} bhi jude hain.` : ""} ${dueLine}`,
    // Style 6: Friendly buddy check-in
    `Dekho, abhi ${formattedTotal} rupees ka pending hisaab hai across ${count} ${billWord}: ${fullList}. ${soonest ? `Bas ${soonest.merchant} ka ${soonestSpoken} wala bill time par bhar dena.` : "Koi urgent due date abhi nahi hai."}`,
    // Style 7: Quick checklist wrap-up
    `Aapki bill checklist ready hai! Total ${formattedTotal} rupees (${count} ${billWord}) — ${fullList}. ${soonestFee > 0 ? `Time par payment karke ${soonestFee.toLocaleString("en-IN")} rupees ki late fee bachayein.` : "Sab kuch track par hai."}`,
    // Style 8: Polite personal assistant
    `Ji, aapke current ${count} ${billWord} ka total ${formattedTotal} rupees hai. Is list mein ${fullList} shamil hain. ${dueLine}`,
    // Style 9: Calm evening summary
    `Aaj ka calm summary: kul ${formattedTotal} rupees payable hai across ${count} ${billWord} — ${fullList}. ${soonest ? `${soonest.merchant} par thoda dhyaan dein.` : "Abhi koi urgent deadline nahi hai."}`,
    // Style 10: Savings-conscious overview
    `Paise bachane ka smart tareeqa: ${count} ${billWord} ka total ${formattedTotal} rupees track ho raha hai, jisme ${fullList} aate hain. ${dueLine}`,
    // Style 11: Crisp bullet-free readout
    `Seedha hisaab: ${formattedTotal} rupees total, ${count} ${billWord} — ${fullList}. ${soonest ? `Sabse pehle ${soonest.merchant} (${soonestSpoken}) due hai.` : "Abhi sabhi bills flexible date par hain."}`,
    // Style 12: Warm household planner
    `Ghar ke kharche ka update: abhi ${count} ${billWord} milakar ${formattedTotal} rupees pending hain. Isme ${fullList} shamil hain. ${dueLine}`,
    // Style 13: Highest-first spotlight
    `Sabse pehle bade kharche ki baat — ${shortItem(highest)} list mein sabse upar hai. Kul ${count} ${billWord} ka total ${formattedTotal} rupees hai: ${fullList}. ${dueLine}`,
    // Style 14: Gentle reminder tone
    `Ek halka sa reminder: aapke ${count} ${billWord} abhi pending hain jinka kul amount ${formattedTotal} rupees hai, yaani ${fullList}. ${soonest ? `${soonest.merchant} ko ${soonestSpoken} tak clear kar lein.` : "Koi jaldi wali due date abhi nahi hai."}`,
    // Style 15: Quick financial pulse
    `Aapka financial pulse: ${count} ${billWord}, kul ${formattedTotal} rupees. Details mein ${fullList} shamil hain. ${dueLine}`,
    // Style 16: Organized ledger voice
    `Aapke ledger ke hisaab se ${formattedTotal} rupees pending hain. In ${count} ${billWord} mein ${fullList} darj hain. ${soonest ? `Next due ${soonest.merchant} ka ${soonestSpoken} ko hai.` : "Abhi koi due date miss hone ka risk nahi hai."}`,
    // Style 17: Light conversational note
    `Chaliye ek baar phir dekh lete hain — ${count} ${billWord} ka total ${formattedTotal} rupees hai, jisme ${fullList} hain. ${dueLine}`,
    // Style 18: Clarity-first breakdown
    `Poora breakdown bilkul saaf hai: ${fullList}. Sab milakar ${count} ${billWord} ka total ${formattedTotal} rupees banta hai. ${dueLine}`,
    // Style 19: Smart tracker update
    `KagazSaathi update: abhi ${count} ${billWord} pending hain aur total ${formattedTotal} rupees hai — ${fullList}. ${soonestFee > 0 ? `Time par pay karke ${soonestFee.toLocaleString("en-IN")} rupees ki penalty se bachein.` : "Sab kuch control mein hai."}`,
    // Style 20: Relaxed daily wrap
    `Aaj ka hisaab aasan shabdon mein: ${formattedTotal} rupees ke ${count} ${billWord} hain — ${fullList}. ${soonest ? `${soonest.merchant} ki date ${soonestSpoken} yaad rakhein.` : "Filhaal koi immediate due date nahi hai."}`,
    // Style 21: Steady financial companion
    `Aapke saath poora hisaab hai: ${count} ${billWord} par ${formattedTotal} rupees pending hain, jisme ${fullList} aate hain. ${dueLine}`,
  ];

  const fallbackSummary = templates[Math.abs(variantIndex) % templates.length];

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    console.warn("[SUMMARY] SARVAM_API_KEY missing, using fallback template");
    return { totalAmount, count, summaryText: fallbackSummary };
  }

  const styleHints = [
    "warm and conversational like a helpful family member",
    "action-first like a smart money-saving coach",
    "insight-led highlighting the biggest vs smallest bill",
    "calm, crisp bullet-free recap ready to be read aloud",
    "energetic morning-briefing anchor summarizing pending bills",
    "calm personal CA / budget advisor breaking down the list",
    "friendly buddy check-in keeping things light and clear",
    "reassuring checklist-style wrap-up focused on peace of mind",
    "polite personal assistant giving a gentle status update",
    "calm evening summary with a relaxed, soothing pace",
    "savings-conscious overview focused on avoiding late fees",
    "crisp, direct readout with zero filler words",
    "warm household planner organizing monthly expenses",
    "highest-expense-first spotlight before listing remaining items",
    "gentle, reassuring reminder tone",
    "quick financial pulse check-in",
    "organized ledger narrator reading numbers clearly",
    "light, friendly conversational recap",
    "clarity-first breakdown starting with the items and ending with the total",
    "smart tracker update highlighting control and readiness",
    "relaxed daily wrap-up in everyday spoken Hinglish",
    "steady, trustworthy financial companion",
  ];
  const styleHint = styleHints[Math.abs(variantIndex) % styleHints.length];

  const facts = {
    count,
    totalRupees: formattedTotal,
    bills: sortedDesc.map((b) => {
      const isGeneric = /^(voice entry|manual entry|scheduled reminder)$/i.test(
        (b.merchant || "").trim(),
      );
      return {
        name: isGeneric ? b.item : b.merchant,
        item: isGeneric ? null : b.item,
        amount: getAmt(b),
        dueDate: b.dueDate ? formatSpokenDate(b.dueDate) : null,
      };
    }),
    soonestDue: soonest
      ? {
          merchant: soonest.merchant,
          spokenDate: soonestSpoken,
          estimatedLateFee: soonestFee,
        }
      : null,
  };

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
            {
              role: "system",
              content: `You are KagazSaathi, a natural Indian voice assistant. Summarize the user's bills in calm, smooth Hinglish/Hindi sentences suited for text-to-speech. Always write the currency word as "rupees" (never "rupaye" or "rupay"). Tone: ${styleHint}. Mention EVERY single record from facts.bills with its exact INR amount—never skip any record. Say each item name directly (e.g., "मोबाइल 10,000 rupees, मिल्क 300 rupees, और चिप्स 200 rupees"), using commas between items and at most ONE "aur" before the last item (never repeat "aur" between every item). NEVER repeat "Voice Entry" before items. Speak dates naturally (like "5 January", never "2027-01-05"). No markdown, no emojis. IMPORTANT: Use fresh phrasing and DO NOT repeat the previous summary's opening or sentence pattern.`,
            },
            {
              role: "user",
              content: `Facts: ${JSON.stringify(facts)}${previousSummary ? `\nPreviousSummaryToAvoid: "${previousSummary}"` : ""}`,
            },
          ],
          temperature: 0.85,
          max_tokens: 1200,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.warn(
        `[SUMMARY] sarvam-105b failed (${response.status}): ${errBody.slice(0, 300)}`,
      );
      return { totalAmount, count, summaryText: fallbackSummary };
    }

    const data = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string; reasoning_content?: string };
      }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      console.warn(
        `[SUMMARY] sarvam-105b empty content (finish_reason=${data.choices?.[0]?.finish_reason}): ${JSON.stringify(data.choices?.[0]?.message).slice(0, 400)}`,
      );
      return { totalAmount, count, summaryText: fallbackSummary };
    }

    console.log("[SUMMARY] Source: sarvam-105b");
    return { totalAmount, count, summaryText: content };
  } catch (err) {
    console.warn(
      `[SUMMARY] sarvam-105b error, using fallback: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { totalAmount, count, summaryText: fallbackSummary };
  }
}

/**
 * Answers a natural language question about the user's current bills using Sarvam 105B.
 * Falls back to exact pure-TypeScript answers when API key is missing or upstream fails.
 */
export async function askAboutBillsWithSarvam105B(
  question: string,
  bills: Bill[],
): Promise<{ answer: string; usedFallback: boolean }> {
  const validBills = Array.isArray(bills) ? bills : [];
  const cleanQ = question.trim();

  if (validBills.length === 0) {
    return {
      answer:
        "Abhi koi bill add nahi hua hai. Pehle bill upload karein ya sample month load karein.",
      usedFallback: true,
    };
  }

  const getAmt = (b: Bill) => (Number.isFinite(Number(b.amount)) ? Number(b.amount) : 0);
  const totalAmount = validBills.reduce((sum, b) => sum + getAmt(b), 0);
  const avgAmount = Math.round(totalAmount / validBills.length);

  const sortedAsc = [...validBills].sort((a, b) => getAmt(a) - getAmt(b));
  const lowestBill = sortedAsc[0];
  const highestBill = sortedAsc[sortedAsc.length - 1];

  const paidBills = validBills.filter((b) => Boolean((b as Bill & { paid?: boolean }).paid));
  const unpaidBills = validBills.filter((b) => !Boolean((b as Bill & { paid?: boolean }).paid));
  const paidTotal = paidBills.reduce((s, b) => s + getAmt(b), 0);
  const pendingTotal = unpaidBills.reduce((s, b) => s + getAmt(b), 0);

  const dueBills = unpaidBills
    .filter((b) => typeof b.dueDate === "string" && b.dueDate.trim().length > 0)
    .sort(
      (a, b) =>
        new Date(a.dueDate as string).getTime() -
        new Date(b.dueDate as string).getTime(),
    );

  const qLower = normalizeDevanagariDigits(cleanQ).toLowerCase();
  const hasAny = (words: string[]) => words.some((w) => qLower.includes(w));

  const categoryTotals: Record<string, number> = {};
  for (const b of validBills) {
    const cat = b.category || "Other";
    categoryTotals[cat] = (categoryTotals[cat] ?? 0) + getAmt(b);
  }

  let deterministicAnswer = `Aapke ${validBills.length} bills ka total kharcha ${totalAmount.toLocaleString("en-IN")} rupees hai (sabse bada: ${highestBill.merchant} ₹${getAmt(highestBill).toLocaleString("en-IN")}, sabse chhota: ${lowestBill.merchant} ₹${getAmt(lowestBill).toLocaleString("en-IN")}).`;

  // 0. Numeric threshold comparison: e.g. "10k se upper", "5000 se zyada", "above 1000", "under 500", "1000 se kam"
  const thresholdMatch = qLower.match(
    /(\d+(?:,\d+)*(?:\.\d+)?)\s*(k|hazaar|hazar|lakh|lac|हज़ार|हजार|लाख)?\b/i,
  );
  const isUpper = hasAny([
    "upper",
    "upar",
    "oopar",
    "above",
    "over",
    "more than",
    "greater",
    "se zyada",
    "se jyada",
    "se bada",
    "se adhik",
    "ज्यादा",
    "ऊपर",
    "अधिक",
    "बड़ा",
    ">",
  ]);
  const isLower = hasAny([
    "under",
    "below",
    "less than",
    "niche",
    "neeche",
    "se kam",
    "se chhota",
    "se chota",
    "कम",
    "नीचे",
    "छोटा",
    "<",
  ]);

  if (thresholdMatch && (isUpper || isLower)) {
    let threshold = Number(thresholdMatch[1].replace(/,/g, ""));
    const unit = thresholdMatch[2]?.toLowerCase();
    if (unit === "k" || unit === "hazaar" || unit === "hazar" || unit === "हज़ार" || unit === "हजार") {
      threshold *= 1000;
    }
    if (unit === "lakh" || unit === "lac" || unit === "लाख") {
      threshold *= 100_000;
    }

    const matched = validBills
      .filter((b) => (isUpper ? getAmt(b) > threshold : getAmt(b) < threshold))
      .sort((a, b) => getAmt(b) - getAmt(a));

    const dirLabel = isUpper ? "se upar" : "se kam";
    if (matched.length === 0) {
      deterministicAnswer = `${threshold.toLocaleString("en-IN")} rupees ${dirLabel} koi bhi bill nahi hai.`;
    } else {
      const list = matched
        .slice(0, 5)
        .map((b) => `${b.item} (${b.merchant}) ₹${getAmt(b).toLocaleString("en-IN")}`)
        .join(", ");
      deterministicAnswer = `${threshold.toLocaleString("en-IN")} rupees ${dirLabel} ${matched.length} ${matched.length === 1 ? "bill hai" : "bills hain"}: ${list}.`;
    }
  }
  // 1. Smallest / lowest / cheapest bill
  else if (
    hasAny([
      "small",
      "lowest",
      "cheap",
      "least",
      "min",
      "minimum",
      "chhota",
      "chota",
      "kam",
      "sasta",
      "less",
      "lowest price",
      "सबसे छोटा",
      "सबसे कम",
      "सस्ता",
    ])
  ) {
    deterministicAnswer = `Sabse chhota bill ${lowestBill.merchant} ka ${lowestBill.item} hai, jiski raqam ${getAmt(lowestBill).toLocaleString("en-IN")} rupees hai.`;
  }
  // 2. Highest / biggest / most expensive bill
  else if (
    hasAny([
      "highest",
      "biggest",
      "largest",
      "expensive",
      "costly",
      "max",
      "maximum",
      "most",
      "zyada",
      "jyada",
      "bada",
      "mehenga",
      "सबसे बड़ा",
      "सबसे ज्यादा",
      "महंगा",
    ])
  ) {
    deterministicAnswer = `Sabse bada bill ${highestBill.merchant} ka ${highestBill.item} hai, jiski raqam ${getAmt(highestBill).toLocaleString("en-IN")} rupees hai.`;
  }
  // 3. Soonest due date
  else if (
    hasAny([
      "due",
      "first",
      "next",
      "soon",
      "deadline",
      "pehle",
      "jaldi",
      "kab",
      "last date",
      "पहले",
      "कब",
      "तारीख",
      "अंतिम",
    ])
  ) {
    if (dueBills.length > 0) {
      const soonest = dueBills[0];
      const fee = estimateLateFeeRs(soonest);
      deterministicAnswer =
        fee > 0
          ? `Sabse pehle ${soonest.merchant} ka ${getAmt(soonest).toLocaleString("en-IN")} rupees ka bill ${soonest.dueDate} ko due hai; samay par bharne se ${fee.toLocaleString("en-IN")} rupees late fee bachegi.`
          : `Sabse pehle ${soonest.merchant} ka ${getAmt(soonest).toLocaleString("en-IN")} rupees ka bill ${soonest.dueDate} ko due hai.`;
    } else {
      deterministicAnswer = "Abhi kisi bhi unpaid bill par due date set nahi hai.";
    }
  }
  // 4. Paid vs pending / unpaid
  else if (hasAny(["unpaid", "pending", "remaining", "baki", "left", "बाकी", "बकाया"])) {
    deterministicAnswer = `${unpaidBills.length} bill pending hain, jinka total ${pendingTotal.toLocaleString("en-IN")} rupees hai.`;
  } else if (hasAny(["paid", "done", "clear", "bhar diya", "भरा", "चुका"])) {
    deterministicAnswer = `${paidBills.length} bill paid hain, jinka total ${paidTotal.toLocaleString("en-IN")} rupees hai.`;
  }
  // 5. Late fees / penalty
  else if (hasAny(["late", "fee", "penalty", "surcharge", "fine", "जुर्माना", "लेन"])) {
    const risk = unpaidBills.reduce((s, b) => s + estimateLateFeeRs(b), 0);
    deterministicAnswer =
      risk > 0
        ? `Time par unpaid bills na bharne par lagbhag ${risk.toLocaleString("en-IN")} rupees late fee lag sakti hai.`
        : "Abhi kisi unpaid bill par late penalty nahi hai.";
  }
  // 6. Average bill
  else if (hasAny(["average", "avg", "mean", "ausat", "औसत"])) {
    deterministicAnswer = `Aapke ${validBills.length} bills ka average kharcha ${avgAmount.toLocaleString("en-IN")} rupees hai.`;
  }
  // 7. Count / how many
  else if (hasAny(["how many", "count", "kitne", "number of", "कितने", "कुल बिल"])) {
    deterministicAnswer = `Aapke ledger mein total ${validBills.length} bills hain (${unpaidBills.length} pending, ${paidBills.length} paid).`;
  }
  // 8. Category queries
  else if (hasAny(["utility", "utilities", "bijli", "electricity", "water", "gas", "wifi", "बिजली", "पानी", "गैस"])) {
    const utilTotal = categoryTotals.Utility ?? 0;
    deterministicAnswer = `Utilities par aapka total kharcha ${utilTotal.toLocaleString("en-IN")} rupees hai.`;
  } else if (hasAny(["grocery", "groceries", "ration", "kirana", "food", "राशन", "किराना", "सब्जी", "दूध"])) {
    const total = categoryTotals.Grocery ?? 0;
    deterministicAnswer = `Grocery par aapka total kharcha ${total.toLocaleString("en-IN")} rupees hai.`;
  } else if (hasAny(["medical", "pharmacy", "medicine", "dawai", "health", "hospital", "दवाई", "मेडिकल"])) {
    const total = categoryTotals.Medical ?? 0;
    deterministicAnswer = `Medical aur pharmacy par aapka total kharcha ${total.toLocaleString("en-IN")} rupees hai.`;
  } else if (hasAny(["shopping", "amazon", "flipkart", "clothes", "कपड़े", "शॉपिंग"])) {
    const total = categoryTotals.Shopping ?? 0;
    deterministicAnswer = `Shopping par aapka total kharcha ${total.toLocaleString("en-IN")} rupees hai.`;
  } else if (hasAny(["rent", "kiraya", "house", "किराया"])) {
    const total = categoryTotals.Rent ?? 0;
    deterministicAnswer = `Rent par aapka total kharcha ${total.toLocaleString("en-IN")} rupees hai.`;
  }
  // 9. List all bills
  else if (hasAny(["list", "all bills", "show", "saare", "sare", "compare"])) {
    const summaryList = sortedAsc
      .map((b) => `${b.merchant} ₹${getAmt(b).toLocaleString("en-IN")}`)
      .join(", ");
    deterministicAnswer = `Aapke bills hain: ${summaryList}. Total: ${totalAmount.toLocaleString("en-IN")} rupaye.`;
  }
  // 10. Specific merchant or item match (ignore generic words like "bill", "entry", "voice", "self", "entered")
  else {
    const genericTokens = new Set([
      "bill",
      "bills",
      "entry",
      "voice",
      "self",
      "entered",
      "receipt",
      "notice",
      "order",
      "monthly",
      "total",
      "paid",
      "price",
    ]);
    const matched = validBills.find((b) => {
      const m = b.merchant?.toLowerCase() ?? "";
      const it = b.item?.toLowerCase() ?? "";
      return (
        (m.length > 2 && !genericTokens.has(m) && qLower.includes(m)) ||
        (it.length > 2 && !genericTokens.has(it) && qLower.includes(it)) ||
        m
          .split(/\s+/)
          .some((tok) => tok.length > 3 && !genericTokens.has(tok) && qLower.includes(tok)) ||
        it
          .split(/\s+/)
          .some((tok) => tok.length > 3 && !genericTokens.has(tok) && qLower.includes(tok))
      );
    });
    if (matched) {
      deterministicAnswer = `${matched.merchant} ka ${matched.item} ${getAmt(matched).toLocaleString("en-IN")} rupaye ka hai${matched.dueDate ? `, due date ${matched.dueDate}` : ""}.`;
    }
  }

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return { answer: deterministicAnswer, usedFallback: true };
  }

  const compactBills = validBills.map((b) => ({
    merchant: b.merchant,
    item: b.item,
    category: b.category,
    amount: getAmt(b),
    dueDate: b.dueDate,
    latePenalty: b.latePenalty,
    paid: Boolean((b as Bill & { paid?: boolean }).paid),
  }));

  const precomputedFacts = {
    count: validBills.length,
    totalAmount,
    averageAmount: avgAmount,
    paidTotal,
    pendingTotal,
    categoryTotals,
    lowestBill: {
      merchant: lowestBill.merchant,
      item: lowestBill.item,
      amount: getAmt(lowestBill),
    },
    highestBill: {
      merchant: highestBill.merchant,
      item: highestBill.item,
      amount: getAmt(highestBill),
    },
    soonestDueBill: dueBills[0]
      ? {
          merchant: dueBills[0].merchant,
          dueDate: dueBills[0].dueDate,
          amount: getAmt(dueBills[0]),
        }
      : null,
  };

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
            {
              role: "system",
              content:
                "You are KagazSaathi, an accurate Indian personal finance assistant. Understand questions in ANY Indian language (Hindi, Hinglish, English, Tamil, Telugu, Bengali, Marathi) including slang like '10k se upper' (>10,000), '500 se kam' (<500), 'sabse chhota', 'sabse bada', or category totals. Filter and compute accurately using ONLY exact numbers from PrecomputedFacts and BillsJSON. Reply in 1-2 crisp, natural Hinglish/Hindi sentences with no markdown.",
            },
            {
              role: "user",
              content: `PrecomputedFacts: ${JSON.stringify(precomputedFacts)}\nBillsJSON: ${JSON.stringify(compactBills)}\n\nQuestion: ${cleanQ}`,
            },
          ],
          temperature: 0.1,
          max_tokens: 1000,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.warn(
        `[ASK] sarvam-105b failed (${response.status}): ${errBody.slice(0, 300)}`,
      );
      return { answer: deterministicAnswer, usedFallback: true };
    }

    const data = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string; reasoning_content?: string };
      }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      console.warn(
        `[ASK] sarvam-105b empty content (finish_reason=${data.choices?.[0]?.finish_reason}): ${JSON.stringify(data.choices?.[0]?.message).slice(0, 400)}`,
      );
      return { answer: deterministicAnswer, usedFallback: true };
    }

    console.log("[ASK] Source: sarvam-105b");
    return { answer: content, usedFallback: false };
  } catch (err) {
    console.warn(
      `[ASK] sarvam-105b error, using fallback: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { answer: deterministicAnswer, usedFallback: true };
  }
}

const VoiceExpenseArraySchema = z.object({
  items: z
    .array(
      z.object({
        item: z.string().min(1),
        merchant: z.string().min(1).optional().default("Voice Entry"),
        category: z.string().optional().default("Other"),
        amount: z.union([z.number(), z.string()]),
        hindiLine: z.string().optional(),
      }),
    )
    .min(1),
});

function inferCategoryFromItem(item: string): BillCategory {
  const lower = item.toLowerCase();
  if (
    /(milk|doodh|dudh|chips|bread|egg|anda|vegetable|sabzi|fruit|rice|chawal|wheat|atta|aata|dal|oil|tel|sugar|chini|tea|chai|coffee|snack|grocery|ration|biscuit|curd|dahi|paneer|butter|lunch|dinner|breakfast|nashta|khana|दूध|सब्जी|चावल|आटा|दाल|चाय|बिस्किट|चिप्स|खाना|नाश्ता)/.test(
      lower,
    )
  ) {
    return "Grocery";
  }
  if (
    /(medicine|dawai|dava|tablet|pill|syrup|pharmacy|doctor|clinic|hospital|apollo|medical|health|vitamin|दवाई|दवा|डॉक्टर)/.test(
      lower,
    )
  ) {
    return "Medical";
  }
  if (
    /(electricity|bijli|bill|water|pani|gas|cylinder|wifi|broadband|internet|recharge|jio|airtel|mobile|phone|बिजली|पानी|गैस|रिचार्ज)/.test(
      lower,
    )
  ) {
    return "Utility";
  }
  if (
    /(rent|kiraya|maintenance|society|house|room|pg|hostel|किराया)/.test(lower)
  ) {
    return "Rent";
  }
  if (
    /(shirt|pant|shoes|shoe|sandal|slipper|chappal|clothes|kapde|bag|amazon|flipkart|myntra|shopping|watch|headphone|earphone|gift|toy|जूते|जूता|चप्पल|कपड़े|शर्ट|बैग)/.test(
      lower,
    )
  ) {
    return "Shopping";
  }
  return "Other";
}

function cleanSpokenItemName(raw: string): string {
  const cleaned = raw
    .replace(
      /(?:₹|\brs\.?|\binr\b|\bbucks?\b|\bru+p+[eiy]*a*y*s*\b|\brup[aeiy]+s*\b|(?<=^|\s)(?:रुप[यएयाेोस]*|रूप[यएयाेोस]*|रु\.?|रू\.?|आर\.?\s*एस\.?|आई\.?\s*एस\.?|आइ\.?\s*एस\.?|आर्\s*एस|अर\s*एस)(?=\s|$))/gi,
      " ",
    )
    .replace(
      /\b(?:kharida|khareeda|kharidi|khareedi|buy|bought|purchase|purchased|kiya|kiye|liya|liye|li|diya|diye|paid|pay|spend|spent|price|cost|rate|worth|total|only|aaj|kal|maine|humne|hum|mera|meri|mere|hai|hain|tha|thi|the|ka|ke|ki|ko|se|mein|me|par|pe|for|from|of|on|to|ya|yaa|aur|kuch|wala|wale|waala|waale|wali|ek|item|bill)\b/gi,
      " ",
    )
    .replace(
      /(?<=^|\s)(?:खरीदा|खरीदी|खरीदे|लिया|लिए|दिया|दिए|किया|किए|आज|कल|मैंने|हमने|मेरा|मेरी|मेरे|वाला|वाले|वाली|कुछ|या|और|का|के|की|को|से|में|पर|है|हैं|था|थी|थे)(?=\s|$)/g,
      " ",
    )
    .replace(/[.,;:|!?-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Daily Expense";
  return cleaned
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function normalizeDevanagariDigits(input: string): string {
  const map: Record<string, string> = {
    "०": "0",
    "१": "1",
    "२": "2",
    "३": "3",
    "४": "4",
    "५": "5",
    "६": "6",
    "७": "7",
    "८": "8",
    "९": "9",
  };
  let out = input.replace(/[०-९]/g, (d) => map[d] ?? d);

  // Convert common spoken Hindi/English number words to digits for better STT capture
  const numberWords: Array<[RegExp, string]> = [
    [/(?<=^|\s)(?:ek|one|एक)(?=\s|$)/gi, "1"],
    [/(?<=^|\s)(?:do|two|दो)(?=\s|$)/gi, "2"],
    [/(?<=^|\s)(?:paanch|panch|five|पांच|पाँच)(?=\s|$)/gi, "5"],
    [/(?<=^|\s)(?:das|ten|दस)(?=\s|$)/gi, "10"],
    [/(?<=^|\s)(?:pandrah|fifteen|पंद्रह)(?=\s|$)/gi, "15"],
    [/(?<=^|\s)(?:bees|twenty|बीस)(?=\s|$)/gi, "20"],
    [/(?<=^|\s)(?:pachees|pachis|twenty five|पच्चीस)(?=\s|$)/gi, "25"],
    [/(?<=^|\s)(?:tees|thirty|तीस)(?=\s|$)/gi, "30"],
    [/(?<=^|\s)(?:chalis|chalees|forty|चालीस)(?=\s|$)/gi, "40"],
    [/(?<=^|\s)(?:pachas|pachaas|fifty|पचास)(?=\s|$)/gi, "50"],
    [/(?<=^|\s)(?:saath|sath|sixty|साठ)(?=\s|$)/gi, "60"],
    [/(?<=^|\s)(?:sattar|seventy|सत्तर)(?=\s|$)/gi, "70"],
    [/(?<=^|\s)(?:assi|eighty|अस्सी)(?=\s|$)/gi, "80"],
    [/(?<=^|\s)(?:nabbe|ninety|नब्बे)(?=\s|$)/gi, "90"],
    [/(?<=^|\s)(?:sau|hundred|सौ)(?=\s|$)/gi, "100"],
  ];
  for (const [pattern, digit] of numberWords) {
    out = out.replace(pattern, digit);
  }
  return out;
}

function parseVoiceExpenseFallback(transcript: string): Bill[] {
  const asciiTranscript = normalizeDevanagariDigits(transcript);
  const normalized = asciiTranscript
    .replace(/\s+(?:and|aur|plus|evam|और|व|மற்றும்|మరియు|এবং|आणि)\s+/gi, " , ")
    .replace(/\s*\+\s*/g, " , ")
    .replace(/\s*&\s*/g, " , ");

  const segments = normalized
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const bills: Bill[] = [];
  const stamp = Date.now().toString().slice(-5);

  segments.forEach((seg, idx) => {
    const amountMatch = seg.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)/i);
    if (!amountMatch) return;
    const amount = Number(amountMatch[1]);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const withoutAmount = seg.replace(amountMatch[0], " ");
    const item = cleanSpokenItemName(withoutAmount);
    const category = inferCategoryFromItem(item);

    bills.push({
      id: `voice-${stamp}-${idx + 1}`,
      merchant: "Voice Entry",
      item,
      category,
      amount,
      previousArrears: null,
      currentCharges: amount,
      dueDate: null,
      latePenalty: null,
      hindiLine: `Aapke ${item} ka ${amount.toLocaleString("en-IN")} rupaye ka kharcha hisaab mein darj kar liya gaya hai.`,
    });
  });

  // Fallback for strings without commas where multiple "<item> <amount>" or "<amount> <item>" pairs occur
  if (bills.length === 0) {
    const pairRegex = /([^\d,]+?)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)\s*(?:rs\.?|rupees?|rupaye|rupay|रुपये|रुपए)?/gi;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = pairRegex.exec(asciiTranscript)) !== null) {
      const amount = Number(match[2]);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const item = cleanSpokenItemName(match[1]);
      if (!item || item === "Daily Expense") continue;
      bills.push({
        id: `voice-${stamp}-${++idx}`,
        merchant: "Voice Entry",
        item,
        category: inferCategoryFromItem(item),
        amount,
        previousArrears: null,
        currentCharges: amount,
        dueDate: null,
        latePenalty: null,
        hindiLine: `Aapke ${item} ka ${amount.toLocaleString("en-IN")} rupaye ka kharcha hisaab mein darj kar liya gaya hai.`,
      });
    }
  }

  return bills;
}

/**
 * Parses a natural spoken multi-item expense (in Hindi/Hinglish/English/regional text)
 * into one or more structured Bill objects using Sarvam 105B with Zod validation
 * and a smart deterministic regex fallback.
 */
export async function parseVoiceExpenseWithSarvam105B(
  transcript: string,
): Promise<{ bills: Bill[]; spokenConfirmation: string; usedFallback: boolean }> {
  const cleanText = transcript.trim();
  const fallbackBills = parseVoiceExpenseFallback(cleanText);

  const makeConfirmation = (parsed: Bill[]) => {
    if (parsed.length === 0) {
      return "Maaf kijiye, daam samajh nahi aaya. Kripya cheez ka naam aur daam saaf bolein, jaise Shoes ka 900 rupaye.";
    }
    const total = parsed.reduce((s, b) => s + b.amount, 0);
    if (parsed.length === 1) {
      const amt = parsed[0].amount.toLocaleString("en-IN");
      const item = parsed[0].item;
      const singleLines = [
        `Aapke ${item} ka ${amt} rupaye ka kharcha hisaab mein darj kar liya gaya hai.`,
        `Bahut achha, ${item} ke ${amt} rupaye aapke ledger mein surakshit likh liye hain.`,
        `${amt} rupaye ka ${item} aapke hisaab mein darj ho gaya hai. Dhanyavaad!`,
      ];
      return singleLines[Math.floor(Math.random() * singleLines.length)];
    }
    const list = parsed
      .map((b) => `${b.item} ${b.amount.toLocaleString("en-IN")} rupaye`)
      .join(", ");
    const multiLines = [
      `Aapke ${parsed.length} kharche darj kar liye gaye hain: ${list}. Kul milakar ${total.toLocaleString("en-IN")} rupaye hue.`,
      `Bahut achha, saara hisaab likh liya hai — ${list}. Kul kharcha ${total.toLocaleString("en-IN")} rupaye hua.`,
    ];
    return multiLines[Math.floor(Math.random() * multiLines.length)];
  };

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      bills: fallbackBills,
      spokenConfirmation: makeConfirmation(fallbackBills),
      usedFallback: true,
    };
  }

  const systemPrompt = `You parse natural spoken Indian daily expenses (Hindi, Hinglish, English, Tamil, Telugu, Bengali, Marathi) into clean, well-ordered expense items.
First understand and normalize the wording order (whether the user says "shoes ka 900 rupay", "900 rupaye ke shoes", or "aaj maine shoes 900 mein liya"), then return ONLY valid JSON matching:
{
  "items": [
    {
      "item": "Clean standardized product/service name in Title Case (e.g. Shoes, Milk, Biscuit, Auto Ride)",
      "merchant": "Voice Entry (or store name if mentioned)",
      "category": "Utility | Grocery | Medical | Shopping | Rent | Other",
      "amount": number,
      "hindiLine": "Polite, respectful, well-mannered 1-sentence Hindi/Hinglish confirmation like 'Aapke Shoes ka 900 rupaye ka kharcha hisaab mein darj kar liya gaya hai.' (do NOT start with 'Ji')"
    }
  ]
}
Split multiple items cleanly. NEVER include currency words (rs, rupay, rupaye, ruppess, ₹, INR) or filler/postposition words (ka, ke, ki, wala, kharida, liya, aaj, maine) in the item name.`;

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
            { role: "user", content: cleanText },
          ],
          temperature: 0.1,
          max_tokens: 1200,
        }),
      },
      LLM_TIMEOUT_MS,
    );

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.warn(
        `[VOICE_PARSE] sarvam-105b failed (${response.status}): ${errBody.slice(0, 300)}`,
      );
      return {
        bills: fallbackBills,
        spokenConfirmation: makeConfirmation(fallbackBills),
        usedFallback: true,
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string; reasoning_content?: string };
      }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      console.warn(
        `[VOICE_PARSE] sarvam-105b empty content (finish_reason=${data.choices?.[0]?.finish_reason}): ${JSON.stringify(data.choices?.[0]?.message).slice(0, 400)}`,
      );
      return {
        bills: fallbackBills,
        spokenConfirmation: makeConfirmation(fallbackBills),
        usedFallback: true,
      };
    }

    const jsonText = content
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .trim();
    const rawParsed = JSON.parse(jsonText) as unknown;
    const validated = VoiceExpenseArraySchema.parse(rawParsed);
    const stamp = Date.now().toString().slice(-5);

    const parsedBills: Bill[] = validated.items
      .map((entry, idx): Bill | null => {
        const amt =
          typeof entry.amount === "number"
            ? entry.amount
            : Number(String(entry.amount).replace(/[^\d.]/g, ""));
        if (!Number.isFinite(amt) || amt <= 0) return null;

        const normCat = BILL_CATEGORIES.includes(entry.category as BillCategory)
          ? (entry.category as BillCategory)
          : inferCategoryFromItem(entry.item);

        return {
          id: `voice-${stamp}-${idx + 1}`,
          merchant: entry.merchant?.trim() || "Voice Entry",
          item: cleanSpokenItemName(entry.item),
          category: normCat,
          amount: Math.round(amt * 100) / 100,
          previousArrears: null,
          currentCharges: Math.round(amt * 100) / 100,
          dueDate: null,
          latePenalty: null,
          hindiLine:
            entry.hindiLine?.trim() ||
            `Aapke ${cleanSpokenItemName(entry.item)} ka ${amt.toLocaleString("en-IN")} rupaye ka kharcha hisaab mein darj kar liya gaya hai.`,
        };
      })
      .filter((b): b is Bill => b !== null);

    if (parsedBills.length === 0) {
      console.warn(
        "[VOICE_PARSE] sarvam-105b parsed 0 valid items, using fallback",
      );
      return {
        bills: fallbackBills,
        spokenConfirmation: makeConfirmation(fallbackBills),
        usedFallback: true,
      };
    }

    console.log("[VOICE_PARSE] Source: sarvam-105b");
    return {
      bills: parsedBills,
      spokenConfirmation: makeConfirmation(parsedBills),
      usedFallback: false,
    };
  } catch (err) {
    console.warn(
      `[VOICE_PARSE] sarvam-105b error, using fallback: ${err instanceof Error ? err.message : String(err)}`,
    );
    return {
      bills: fallbackBills,
      spokenConfirmation: makeConfirmation(fallbackBills),
      usedFallback: true,
    };
  }
}

function intToEnglishWords(n: number): string {
  if (n === 0) return "zero";
  const ones = [
    "",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ];
  const tens = [
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
  ];

  const belowThousand = (num: number): string => {
    if (num === 0) return "";
    if (num < 20) return ones[num];
    if (num < 100) {
      return `${tens[Math.floor(num / 10)]}${num % 10 ? ` ${ones[num % 10]}` : ""}`;
    }
    const rem = num % 100;
    return `${ones[Math.floor(num / 100)]} hundred${rem ? ` ${belowThousand(rem)}` : ""}`;
  };

  const parts: string[] = [];
  let rem = Math.floor(n);

  const crore = Math.floor(rem / 10_000_000);
  if (crore > 0) {
    parts.push(`${belowThousand(crore)} crore`);
    rem %= 10_000_000;
  }
  const lakh = Math.floor(rem / 100_000);
  if (lakh > 0) {
    parts.push(`${belowThousand(lakh)} lakh`);
    rem %= 100_000;
  }
  const thousand = Math.floor(rem / 1000);
  if (thousand > 0) {
    parts.push(`${belowThousand(thousand)} thousand`);
    rem %= 1000;
  }
  if (rem > 0) {
    parts.push(belowThousand(rem));
  }
  return parts.join(" ");
}

/**
 * Converts numeric amounts (e.g. "76,559.46", "₹4,200", "40") into spoken English words
 * so Bulbul v4-Flash pronounces numbers in clear English ("seventy six thousand...")
 * instead of Hindi number words ("chhiyattar hazaar...").
 */
export function convertNumbersToEnglishSpeech(text: string): string {
  return text
    .replace(/\b(?:rupaye|rupay|rupya)\b/gi, "rupees")
    .replace(/₹?\s*(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?/g, (full, intPart: string, decPart?: string) => {
    const num = Number(intPart.replace(/,/g, ""));
    if (!Number.isFinite(num) || num > 999_999_999) return full;

    const leadingSpace = /^\s/.test(full) ? " " : "";
    let words = intToEnglishWords(num);
    if (decPart && Number(decPart) > 0) {
      const decNum = Number(decPart);
      words += ` point ${intToEnglishWords(decNum)}`;
    }
    return `${leadingSpace}${words}`;
  });
}

/**
 * Transcribes spoken audio (e.g. from Expo Go mic recording) via Sarvam Speech-to-Text.
 */
export async function transcribeSpeechWithSarvam(
  audioBuffer: Buffer,
  filename: string,
  mimeType: string,
  lang: SupportedLanguage,
): Promise<string> {
  const apiKey = getApiKey();
  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], {
    type: mimeType || "audio/m4a",
  });
  form.append("file", blob, filename || "voice.m4a");
  form.append("model", "saaras:v4");
  form.append("mode", "codemix");
  form.append("language_code", lang);

  const response = await fetchWithTimeout(
    `${SARVAM_BASE_URL}/speech-to-text`,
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
      `Sarvam Speech-to-Text failed (${response.status}): ${errText || response.statusText}`,
    );
  }

  const data = (await response.json()) as { transcript?: string };
  return data.transcript?.trim() ?? "";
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
  const spokenText =
    lang === "hi-IN" ? convertNumbersToEnglishSpeech(text) : text;

  const normalizedSpeaker =
    !speaker || speaker === "anushka" ? "aparna_hi_customer" : speaker;

  const callTts = (spk: string) =>
    fetchWithTimeout(
      `${SARVAM_BASE_URL}/text-to-speech/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          text: spokenText,
          target_language_code: lang,
          model: "bulbul:v4-flash",
          speaker: spk,
          output_audio_codec: "mp3",
          pace: safePace,
        }),
      },
      API_TIMEOUT_MS,
    );

  const res = await callTts(normalizedSpeaker);
  if (!res.ok && normalizedSpeaker !== "aparna_hi_customer") {
    return callTts("aparna_hi_customer");
  }
  return res;
}
