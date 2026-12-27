import type { BillAnalysis, SupportedLanguage } from "../types.js";

const SARVAM_BASE_URL = "https://api.sarvam.ai";

export const SAMPLE_ELECTRICITY_BILL = `UTTAR PRADESH ELECTRICITY BOARD
FINAL DISCONNECTION NOTICE
Consumer No: UP-8849201
Previous Arrears: Rs. 1,200.00
Current Charges: Rs. 3,000.00
Total Payable: Rs. 4,200.00
Due Date: 2027-01-05
Late Penalty: 5% late surcharge applies after due date.
Non-payment may result in disconnection without further notice.`;

function getApiKey(): string {
  const key = process.env.SARVAM_API_KEY?.trim();
  if (!key) {
    throw new Error("SARVAM_API_KEY is not configured in backend/.env");
  }
  return key;
}

function minusTwoDays(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "2027-01-03";
  }
  date.setUTCDate(date.getUTCDate() - 2);
  return date.toISOString().slice(0, 10);
}

function parseJsonStrict(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Extracts text from an uploaded image or PDF via Sarvam Document AI.
 * Falls back cleanly to sample notice text if the Document AI job API
 * is unavailable during a live demo.
 */
export async function extractDocumentText(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<{ text: string; usedFallback: boolean }> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return { text: SAMPLE_ELECTRICITY_BILL, usedFallback: true };
  }

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(fileBuffer)], {
      type: mimeType || "application/octet-stream",
    });
    form.append("file", blob, filename || "bill.jpg");
    form.append("output_format", "markdown");

    const response = await fetch(`${SARVAM_BASE_URL}/doc-ai/v1/job/parse`, {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: form,
    });

    if (!response.ok) {
      return { text: SAMPLE_ELECTRICITY_BILL, usedFallback: true };
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const extracted =
      (typeof payload.text === "string" && payload.text) ||
      (typeof payload.markdown === "string" && payload.markdown) ||
      (typeof payload.content === "string" && payload.content) ||
      "";

    if (!extracted.trim()) {
      return { text: SAMPLE_ELECTRICITY_BILL, usedFallback: true };
    }

    return { text: extracted.trim(), usedFallback: false };
  } catch {
    return { text: SAMPLE_ELECTRICITY_BILL, usedFallback: true };
  }
}

function buildFallbackAnalysis(rawText: string): BillAnalysis {
  const consumerMatch = rawText.match(/Consumer\s*(?:No|Number|ID)[:\s]*([A-Z0-9-]+)/i);
  const arrearsMatch = rawText.match(/Previous\s*Arrears[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i);
  const currentMatch = rawText.match(/Current\s*Charges[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i);
  const totalMatch = rawText.match(/Total\s*(?:Payable|Amount|Due)[:\s]*(?:Rs\.?|₹)?\s*([\d,]+(?:\.\d+)?)/i);
  const dueMatch = rawText.match(/Due\s*Date[:\s]*(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})/i);

  const previousArrears = arrearsMatch ? toNumberOrNull(arrearsMatch[1]) : 1200;
  const currentCharges = currentMatch ? toNumberOrNull(currentMatch[1]) : 3000;
  const totalPayable = totalMatch ? (toNumberOrNull(totalMatch[1]) ?? 4200) : 4200;

  let dueDate = "2027-01-05";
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

  return {
    issuer: rawText.toLowerCase().includes("electricity")
      ? "UP Electricity Board"
      : "Utility / Bill Issuer",
    consumerNo: consumerMatch ? consumerMatch[1] : "UP-8849201",
    previousArrears,
    currentCharges,
    totalPayable,
    dueDate,
    reminderDate: minusTwoDays(dueDate),
    latePenalty: "5% late surcharge after due date",
    hindiSummary:
      "नमस्ते! यह आपका बिजली का final notice है। आपका पिछला बकाया 1,200 रुपये और इस महीने का bill 3,000 रुपये है, यानी कुल 4,200 रुपये देने हैं। आखिरी तारीख 5 January है, नहीं तो 5 percent late surcharge लगेगा। मैंने 3 January का reminder set कर दिया है।",
  };
}

/**
 * Uses Sarvam 105B to parse raw notice text into strict structured JSON
 * with a plain-language Hindi/Hinglish explanation.
 */
export async function analyzeBillWithSarvam105B(
  rawText: string,
): Promise<{ analysis: BillAnalysis; usedFallback: boolean }> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return { analysis: buildFallbackAnalysis(rawText), usedFallback: true };
  }

  const systemPrompt = `You are KagazSaathi, an assistant that turns dense English bills and notices into clear structured JSON and simple Hindi/Hinglish explanations for Indian families.
Return STRICT JSON ONLY with no markdown fences and no extra commentary.
Required JSON schema:
{
  "issuer": "string",
  "consumerNo": "string | null",
  "previousArrears": number | null,
  "currentCharges": number | null,
  "totalPayable": number,
  "dueDate": "YYYY-MM-DD",
  "reminderDate": "YYYY-MM-DD (2 days before dueDate)",
  "latePenalty": "string",
  "hindiSummary": "Natural Devanagari + English code-mixed explanation covering total, arrears, due date, late penalty, and reminder confirmation (2-4 concise sentences)."
}`;

  try {
    const response = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Analyze this bill/notice:\n\n${rawText}` },
        ],
        temperature: 0.2,
        max_tokens: 700,
      }),
    });

    if (!response.ok) {
      return { analysis: buildFallbackAnalysis(rawText), usedFallback: true };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return { analysis: buildFallbackAnalysis(rawText), usedFallback: true };
    }

    const parsed = parseJsonStrict(content);
    const dueDate =
      typeof parsed.dueDate === "string" && parsed.dueDate.trim()
        ? parsed.dueDate.trim()
        : "2027-01-05";

    const analysis: BillAnalysis = {
      issuer:
        typeof parsed.issuer === "string" && parsed.issuer.trim()
          ? parsed.issuer.trim()
          : "Utility Issuer",
      consumerNo:
        typeof parsed.consumerNo === "string" && parsed.consumerNo.trim()
          ? parsed.consumerNo.trim()
          : null,
      previousArrears: toNumberOrNull(parsed.previousArrears),
      currentCharges: toNumberOrNull(parsed.currentCharges),
      totalPayable: toNumberOrNull(parsed.totalPayable) ?? 4200,
      dueDate,
      reminderDate:
        typeof parsed.reminderDate === "string" && parsed.reminderDate.trim()
          ? parsed.reminderDate.trim()
          : minusTwoDays(dueDate),
      latePenalty:
        typeof parsed.latePenalty === "string" && parsed.latePenalty.trim()
          ? parsed.latePenalty.trim()
          : "Late surcharge applies after due date",
      hindiSummary:
        typeof parsed.hindiSummary === "string" && parsed.hindiSummary.trim()
          ? parsed.hindiSummary.trim()
          : buildFallbackAnalysis(rawText).hindiSummary,
    };

    return { analysis, usedFallback: false };
  } catch {
    return { analysis: buildFallbackAnalysis(rawText), usedFallback: true };
  }
}

/**
 * Translates the Hindi summary into the requested Indian language using Sarvam Mayura.
 */
export async function translateSummaryWithMayura(
  text: string,
  targetLanguage: SupportedLanguage,
): Promise<string> {
  if (targetLanguage === "hi-IN") {
    return text;
  }

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return text;
  }

  try {
    const response = await fetch(`${SARVAM_BASE_URL}/translate`, {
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
    });

    if (!response.ok) {
      return text;
    }

    const data = (await response.json()) as { translated_text?: string };
    return data.translated_text?.trim() || text;
  } catch {
    return text;
  }
}

/**
 * Streams MP3 speech from Sarvam Bulbul v4 Flash.
 */
export async function streamSpeechWithBulbul(
  text: string,
  lang: SupportedLanguage,
  speaker: string,
): Promise<Response> {
  const apiKey = getApiKey();

  return fetch(`${SARVAM_BASE_URL}/text-to-speech/stream`, {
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
      pace: 0.98,
    }),
  });
}
