export type SupportedLanguage =
  | "hi-IN"
  | "ta-IN"
  | "te-IN"
  | "bn-IN"
  | "mr-IN";

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  "hi-IN",
  "ta-IN",
  "te-IN",
  "bn-IN",
  "mr-IN",
];

export interface BillAnalysis {
  issuer: string;
  consumerNo: string | null;
  previousArrears: number | null;
  currentCharges: number | null;
  totalPayable: number;
  dueDate: string;
  reminderDate: string;
  latePenalty: string;
  hindiSummary: string;
}

export interface AnalyzeResponse extends BillAnalysis {
  targetLanguage: SupportedLanguage;
  extractedText: string;
  pipelineMode: "live" | "fallback";
}
