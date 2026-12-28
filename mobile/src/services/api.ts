import { Platform } from "react-native";
import { API_BASE_URL } from "../config";
import type {
  Bill,
  ExpenseSummaryResponse,
  SampleId,
  SupportedLanguage,
} from "../types/bill";

async function parseApiError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {
    // Use raw response text
  }
  return text || `Server error (${response.status})`;
}

export async function analyzeSampleBill(
  sampleId: SampleId,
  targetLanguage: SupportedLanguage,
): Promise<Bill> {
  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sampleId, targetLanguage }),
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const data = (await response.json()) as Omit<Bill, "addedAt">;
  return {
    ...data,
    addedAt: new Date().toISOString(),
  };
}

export async function analyzeBillText(
  rawText: string,
  targetLanguage: SupportedLanguage,
): Promise<Bill> {
  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawText, targetLanguage }),
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const data = (await response.json()) as Omit<Bill, "addedAt">;
  return {
    ...data,
    addedAt: new Date().toISOString(),
  };
}

export async function analyzeBillFile(
  fileUri: string,
  fileName: string,
  mimeType: string,
  targetLanguage: SupportedLanguage,
  webFile?: File,
): Promise<Bill> {
  const formData = new FormData();
  formData.append("targetLanguage", targetLanguage);

  if (Platform.OS === "web") {
    if (webFile) {
      formData.append("file", webFile, fileName || webFile.name || "bill.jpg");
    } else {
      const fileResponse = await fetch(fileUri);
      const blob = await fileResponse.blob();
      formData.append("file", blob, fileName || "bill.jpg");
    }
  } else {
    formData.append("file", {
      uri: fileUri,
      name: fileName || "bill.jpg",
      type: mimeType || "image/jpeg",
    } as unknown as Blob);
  }

  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const data = (await response.json()) as Omit<Bill, "addedAt">;
  return {
    ...data,
    addedAt: new Date().toISOString(),
  };
}

export async function fetchExpenseSummary(
  bills: Bill[],
  targetLanguage: SupportedLanguage,
  options?: { variantIndex?: number; previousSummary?: string },
): Promise<ExpenseSummaryResponse> {
  const response = await fetch(`${API_BASE_URL}/api/expense-summary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bills,
      targetLanguage,
      variantIndex: options?.variantIndex,
      previousSummary: options?.previousSummary,
    }),
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  return (await response.json()) as ExpenseSummaryResponse;
}

export function getSpeakUrl(
  text: string,
  lang: SupportedLanguage,
  speaker = "aparna_hi_customer",
  pace = 0.98,
): string {
  const params = new URLSearchParams({
    text,
    lang,
    speaker,
    pace: String(pace),
  });
  return `${API_BASE_URL}/api/speak?${params.toString()}`;
}

export async function fetchBackendHealth(): Promise<{
  status: string;
  cachedClips: number;
}> {
  const response = await fetch(`${API_BASE_URL}/api/health`);
  if (!response.ok) {
    throw new Error(`Health check failed (${response.status})`);
  }
  return (await response.json()) as { status: string; cachedClips: number };
}

export async function askAboutBills(
  question: string,
  bills: Bill[],
  targetLanguage: SupportedLanguage,
): Promise<{ answer: string; usedFallback?: boolean }> {
  const response = await fetch(`${API_BASE_URL}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, bills, targetLanguage }),
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  return (await response.json()) as { answer: string; usedFallback?: boolean };
}

export async function parseVoiceExpense(
  transcript: string,
  targetLanguage: SupportedLanguage,
): Promise<{
  bills: Bill[];
  spokenConfirmation: string;
  usedFallback?: boolean;
}> {
  const response = await fetch(`${API_BASE_URL}/api/voice-expense`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, targetLanguage }),
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  const data = (await response.json()) as {
    bills: Array<Omit<Bill, "addedAt">>;
    spokenConfirmation: string;
    usedFallback?: boolean;
  };
  const now = new Date().toISOString();
  return {
    bills: data.bills.map((b) => ({
      ...b,
      addedAt: now,
    })),
    spokenConfirmation: data.spokenConfirmation,
    usedFallback: data.usedFallback,
  };
}

export async function transcribeAudioFile(
  fileUri: string,
  targetLanguage: SupportedLanguage,
): Promise<string> {
  const formData = new FormData();
  formData.append("targetLanguage", targetLanguage);
  formData.append("file", {
    uri: fileUri,
    name: "voice.m4a",
    type: "audio/m4a",
  } as unknown as Blob);

  const response = await fetch(`${API_BASE_URL}/api/transcribe`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }

  const data = (await response.json()) as { transcript?: string };
  return data.transcript?.trim() ?? "";
}

export async function fetchRemoteBills(token: string): Promise<Bill[]> {
  const response = await fetch(`${API_BASE_URL}/api/bills`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  const data = (await response.json()) as { bills?: Bill[] };
  return Array.isArray(data.bills) ? data.bills : [];
}

export async function syncRemoteBills(
  bills: Bill[],
  token: string,
): Promise<Bill[]> {
  const response = await fetch(`${API_BASE_URL}/api/bills`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ bills }),
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  const data = (await response.json()) as { bills?: Bill[] };
  return Array.isArray(data.bills) ? data.bills : bills;
}
