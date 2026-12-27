export type SupportedLanguage =
  | "hi-IN"
  | "ta-IN"
  | "te-IN"
  | "bn-IN"
  | "mr-IN";

export interface LanguageOption {
  code: SupportedLanguage;
  label: string;
  speaker: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "hi-IN", label: "Hindi", speaker: "aparna_hi_customer" },
  { code: "ta-IN", label: "Tamil", speaker: "anushka" },
  { code: "te-IN", label: "Telugu", speaker: "anushka" },
  { code: "bn-IN", label: "Bengali", speaker: "anushka" },
  { code: "mr-IN", label: "Marathi", speaker: "aparna_hi_customer" },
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
  targetLanguage: SupportedLanguage;
  extractedText?: string;
  pipelineMode?: "live" | "fallback";
}

export interface SavedBill extends BillAnalysis {
  id: string;
  paid: boolean;
  savedAt: string;
  notificationId?: string | null;
}

export const SAMPLE_ELECTRICITY_BILL_TEXT = `UTTAR PRADESH ELECTRICITY BOARD
FINAL DISCONNECTION NOTICE
Consumer No: UP-8849201
Previous Arrears: Rs. 1,200.00
Current Charges: Rs. 3,000.00
Total Payable: Rs. 4,200.00
Due Date: 2027-01-05
Late Penalty: 5% late surcharge applies after due date.
Non-payment may result in disconnection without further notice.`;
