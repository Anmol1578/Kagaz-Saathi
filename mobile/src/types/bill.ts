export type SupportedLanguage =
  | "hi-IN"
  | "ta-IN"
  | "te-IN"
  | "bn-IN"
  | "mr-IN";

export type BillCategory =
  | "Utility"
  | "Grocery"
  | "Medical"
  | "Shopping"
  | "Rent"
  | "Other";

export const FILTER_CATEGORIES: ReadonlyArray<"All" | BillCategory> = [
  "All",
  "Utility",
  "Grocery",
  "Medical",
  "Shopping",
  "Rent",
  "Other",
];

export type SampleId = "electricity" | "grocery" | "pharmacy";
export type SortOption = "newest" | "highest" | "dueSoon";

export interface LanguageOption {
  code: SupportedLanguage;
  shortCode: "HI" | "TA" | "TE" | "BN" | "MR";
  label: string;
  speaker: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "hi-IN", shortCode: "HI", label: "Hindi", speaker: "aparna_hi_customer" },
  { code: "ta-IN", shortCode: "TA", label: "Tamil", speaker: "aparna_hi_customer" },
  { code: "te-IN", shortCode: "TE", label: "Telugu", speaker: "aparna_hi_customer" },
  { code: "bn-IN", shortCode: "BN", label: "Bengali", speaker: "aparna_hi_customer" },
  { code: "mr-IN", shortCode: "MR", label: "Marathi", speaker: "aparna_hi_customer" },
];

export const SAMPLE_CHIPS: Array<{
  id: SampleId;
  name: string;
  amountLabel: string;
}> = [
  { id: "electricity", name: "Electricity", amountLabel: "₹4,200" },
  { id: "grocery", name: "Grocery", amountLabel: "₹1,250" },
  { id: "pharmacy", name: "Pharmacy", amountLabel: "₹680" },
];

export interface Bill {
  id: string;
  merchant: string;
  item: string;
  category: BillCategory;
  customCategory?: string;
  billType?: string;
  amount: number;
  previousArrears: number | null;
  currentCharges: number | null;
  dueDate: string | null;
  latePenalty: string | null;
  hindiLine: string;
  targetLanguage: SupportedLanguage;
  extractedText?: string;
  pipelineMode?: "live" | "fallback";
  addedAt: string;
  paid?: boolean;
  reminderAt?: string | null;
  notificationId?: string | null;
}

export interface ExpenseSummaryResponse {
  totalAmount: number;
  count: number;
  summaryText: string;
}
