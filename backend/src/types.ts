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

export type BillCategory =
  | "Utility"
  | "Grocery"
  | "Medical"
  | "Shopping"
  | "Rent"
  | "Other";

export const BILL_CATEGORIES: readonly BillCategory[] = [
  "Utility",
  "Grocery",
  "Medical",
  "Shopping",
  "Rent",
  "Other",
];

export type SampleId = "electricity" | "grocery" | "pharmacy";

export interface Bill {
  id: string;
  merchant: string;
  item: string;
  category: BillCategory;
  amount: number;
  previousArrears: number | null;
  currentCharges: number | null;
  dueDate: string | null;
  latePenalty: string | null;
  hindiLine: string;
}

export interface AnalyzeResponse extends Bill {
  targetLanguage: SupportedLanguage;
  extractedText: string;
  pipelineMode: "live" | "fallback";
  translationFallback?: boolean;
}

export interface ExpenseSummaryRequest {
  bills: Bill[];
  targetLanguage?: SupportedLanguage;
}

export interface ExpenseSummaryResponse {
  totalAmount: number;
  count: number;
  summaryText: string;
  translationFallback?: boolean;
}

export interface AskBillsRequest {
  question: string;
  bills: Bill[];
  targetLanguage?: SupportedLanguage;
}

export interface AskBillsResponse {
  answer: string;
  usedFallback: boolean;
  translationFallback?: boolean;
}

export interface VoiceExpenseRequest {
  transcript: string;
  targetLanguage?: SupportedLanguage;
}

export interface VoiceExpenseResponse {
  bills: Bill[];
  spokenConfirmation: string;
  usedFallback: boolean;
  translationFallback?: boolean;
}
