import { Platform } from "react-native";
import type { BillAnalysis, SupportedLanguage } from "../types/bill";

const DEFAULT_API_URL =
  Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://localhost:3000";

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") || DEFAULT_API_URL;

export async function analyzeBillText(
  rawText: string,
  targetLanguage: SupportedLanguage,
): Promise<BillAnalysis> {
  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawText, targetLanguage }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(errBody || `Server error (${response.status})`);
  }

  return (await response.json()) as BillAnalysis;
}

export async function analyzeBillFile(
  fileUri: string,
  fileName: string,
  mimeType: string,
  targetLanguage: SupportedLanguage,
): Promise<BillAnalysis> {
  const formData = new FormData();
  formData.append("targetLanguage", targetLanguage);
  formData.append("file", {
    uri: fileUri,
    name: fileName || "bill.jpg",
    type: mimeType || "image/jpeg",
  } as unknown as Blob);

  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(errBody || `Upload failed (${response.status})`);
  }

  return (await response.json()) as BillAnalysis;
}

export function getSpeakUrl(
  text: string,
  lang: SupportedLanguage,
  speaker = "aparna_hi_customer",
): string {
  const params = new URLSearchParams({
    text,
    lang,
    speaker,
  });
  return `${API_BASE_URL}/api/speak?${params.toString()}`;
}
