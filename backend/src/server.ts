import { clerkMiddleware, getAuth } from "@clerk/express";
import cors from "cors";
import dotenv from "dotenv";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import multer from "multer";
import { z } from "zod";
import { startKeepAlive } from "./lib/keepAlive.js";
import {
  getUserBills,
  saveUserBills,
} from "./services/billsStore.js";
import {
  analyzeBillWithSarvam105B,
  askAboutBillsWithSarvam105B,
  buildDynamicExpenseSummaryWithSarvam,
  extractDocumentText,
  getSampleBill,
  isSampleId,
  parseVoiceExpenseWithSarvam105B,
  streamSpeechWithBulbul,
  transcribeSpeechWithSarvam,
  translateSummaryWithMayura,
} from "./services/sarvam.js";
import {
  SUPPORTED_LANGUAGES,
  type AnalyzeResponse,
  type AskBillsResponse,
  type Bill,
  type ExpenseSummaryResponse,
  type SupportedLanguage,
  type VoiceExpenseResponse,
} from "./types.js";

dotenv.config();

const app = express();
app.disable("x-powered-by");
const PORT = Number(process.env.PORT) || 3000;

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

function resolveUploadMimeType(mimetype: string, originalname: string): string | null {
  const mime = (mimetype || "").toLowerCase().trim();
  if (mime === "image/jpg") return "image/jpeg";
  if (mime.startsWith("image/")) return mime;
  if (mime === "application/pdf" || mime === "text/plain") return mime;

  if (!mime || mime === "application/octet-stream") {
    const ext = originalname.split(".").pop()?.toLowerCase() ?? "";
    if (ext === "pdf") return "application/pdf";
    if (ext === "txt") return "text/plain";
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    if (ext === "heic") return "image/heic";
    if (ext === "heif") return "image/heif";
    if (ext === "gif") return "image/gif";
    if (ext === "bmp") return "image/bmp";
    if (ext === "jpg" || ext === "jpeg" || !ext) return "image/jpeg";
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const resolved = resolveUploadMimeType(file.mimetype, file.originalname);
    if (resolved) {
      file.mimetype = resolved;
      cb(null, true);
    } else {
      cb(
        new Error(
          `Unsupported file type (${file.mimetype}). Please upload an image, PDF, or text bill.`,
        ),
      );
    }
  },
});

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    if (
      !mime ||
      mime.startsWith("audio/") ||
      mime === "video/webm" ||
      mime === "application/octet-stream"
    ) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported audio format."));
    }
  },
});

// Lightweight per-IP rate limiter for public AI/TTS routes (120 req/min)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 120;

function apiRateLimiter(req: Request, res: Response, next: NextFunction) {
  if (req.path === "/api/health" || req.method === "OPTIONS") {
    next();
    return;
  }
  const ip =
    (typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
      : undefined) ||
    req.ip ||
    "unknown";
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    if (rateBuckets.size > 5000) rateBuckets.clear();
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: "Too many requests. Please wait a moment and try again.",
    });
    return;
  }
  next();
}

// Bounded LRU audio cache keyed by `${lang}:${speaker}:${pace}:${text}`
const MAX_AUDIO_CACHE_SIZE = 75;
const audioCache = new Map<string, Buffer>();
let cacheHits = 0;
let cacheMisses = 0;

function getCachedAudio(key: string): Buffer | undefined {
  const hit = audioCache.get(key);
  if (!hit) return undefined;
  // Refresh LRU position
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function setCachedAudio(key: string, buffer: Buffer): void {
  if (audioCache.has(key)) {
    audioCache.delete(key);
  } else if (audioCache.size >= MAX_AUDIO_CACHE_SIZE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey !== undefined) {
      audioCache.delete(oldestKey);
    }
  }
  audioCache.set(key, buffer);
}

const explicitOrigins = new Set<string>([
  "http://localhost:8081",
  "http://localhost:19006",
  "http://localhost:3000",
  "http://127.0.0.1:8081",
  "http://127.0.0.1:19006",
  "http://127.0.0.1:3000",
]);

if (process.env.FRONTEND_URL?.trim()) {
  explicitOrigins.add(process.env.FRONTEND_URL.trim().replace(/\/+$/, ""));
}
if (process.env.ALLOWED_ORIGINS?.trim()) {
  for (const origin of process.env.ALLOWED_ORIGINS.split(",")) {
    const clean = origin.trim().replace(/\/+$/, "");
    if (clean) explicitOrigins.add(clean);
  }
}

function isOriginAllowed(origin: string | undefined): boolean {
  // Allow non-browser clients (Expo Go native, curl, Render health checks)
  if (!origin) return true;
  const clean = origin.replace(/\/+$/, "");
  if (explicitOrigins.has(clean)) return true;
  // Allow Vercel preview and production deployments
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return true;
  // Allow local / LAN dev origins
  if (
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?$/i.test(
      clean,
    )
  ) {
    return true;
  }
  return false;
}

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS blocked for origin: ${origin}`));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "2mb" }));
app.use("/api", apiRateLimiter);

app.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

if (
  process.env.CLERK_SECRET_KEY?.trim() &&
  process.env.CLERK_PUBLISHABLE_KEY?.trim()
) {
  app.use(
    "/api/bills",
    clerkMiddleware({
      secretKey: process.env.CLERK_SECRET_KEY.trim(),
      publishableKey: process.env.CLERK_PUBLISHABLE_KEY.trim(),
    }),
  );
}

function getAuthenticatedUserId(req: Request, res: Response): string | null {
  if (
    !process.env.CLERK_SECRET_KEY?.trim() ||
    !process.env.CLERK_PUBLISHABLE_KEY?.trim()
  ) {
    res.status(503).json({
      error:
        "Clerk is not configured on the backend (missing CLERK_SECRET_KEY or CLERK_PUBLISHABLE_KEY).",
    });
    return null;
  }
  const auth = getAuth(req);
  if (!auth.userId) {
    res.status(401).json({ error: "Sign in required to sync bills." });
    return null;
  }
  return auth.userId;
}

function normalizeLanguage(value: unknown): SupportedLanguage {
  if (
    typeof value === "string" &&
    SUPPORTED_LANGUAGES.includes(value as SupportedLanguage)
  ) {
    return value as SupportedLanguage;
  }
  return "hi-IN";
}

app.get("/", (_req: Request, res: Response) => {
  res.json({
    service: "KagazSaathi API",
    status: "ok",
    endpoints: [
      "GET /api/health",
      "POST /api/analyze",
      "POST /api/expense-summary",
      "POST /api/ask",
      "POST /api/voice-expense",
      "POST /api/transcribe",
      "GET /api/speak",
      "GET /api/bills (protected)",
      "PUT /api/bills (protected)",
    ],
    uiHint: "Start the Expo Web app with: cd mobile && npx expo start --web",
  });
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
    cachedClips: audioCache.size,
    maxCacheSize: MAX_AUDIO_CACHE_SIZE,
    cacheHits,
    cacheMisses,
  });
});

app.post(
  "/api/analyze",
  (req: Request, res: Response, next: NextFunction) => {
    upload.single("file")(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(400).json({
            error: "File is too large. Maximum allowed size is 20 MB.",
          });
          return;
        }
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof Error) {
        res.status(400).json({ error: err.message });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      const targetLanguage = normalizeLanguage(
        req.body?.targetLanguage ?? req.query?.targetLanguage,
      );

      const sampleIdParam = req.body?.sampleId ?? req.query?.sampleId;
      if (isSampleId(sampleIdParam)) {
        const sample = getSampleBill(sampleIdParam);
        const localized = await translateSummaryWithMayura(
          sample.hindiLine,
          targetLanguage,
        );
        const payload: AnalyzeResponse = {
          ...sample,
          hindiLine: localized.text,
          targetLanguage,
          extractedText: `${sample.merchant} - ${sample.item} - ₹${sample.amount}`,
          pipelineMode: "fallback",
          translationFallback: localized.translationFallback,
        };
        res.json(payload);
        return;
      }

      let extractedText = "";
      let ocrUsed = false;

      if (req.file) {
        if (req.file.mimetype === "text/plain") {
          extractedText = req.file.buffer.toString("utf8").trim();
        } else {
          extractedText = await extractDocumentText(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
          );
          ocrUsed = true;
        }
      } else if (
        typeof req.body?.rawText === "string" &&
        req.body.rawText.trim()
      ) {
        extractedText = req.body.rawText.trim();
      } else {
        res.status(400).json({
          error:
            "Please upload a JPG/PNG/WebP/PDF file, provide rawText, or specify sampleId (electricity, grocery, pharmacy).",
        });
        return;
      }

      const { bill, usedFallback: llmFallback } =
        await analyzeBillWithSarvam105B(extractedText);

      const localized = await translateSummaryWithMayura(
        bill.hindiLine,
        targetLanguage,
      );

      const payload: AnalyzeResponse = {
        ...bill,
        hindiLine: localized.text,
        targetLanguage,
        extractedText,
        pipelineMode: llmFallback && !ocrUsed ? "fallback" : "live",
        translationFallback: localized.translationFallback,
      };

      res.json(payload);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to analyze bill";
      res.status(500).json({ error: message });
    }
  },
);

app.post("/api/expense-summary", async (req: Request, res: Response) => {
  try {
    const bills = Array.isArray(req.body?.bills)
      ? (req.body.bills as Bill[])
      : [];
    const targetLanguage = normalizeLanguage(req.body?.targetLanguage);
    const variantIndex = Number.isFinite(Number(req.body?.variantIndex))
      ? Number(req.body.variantIndex)
      : Math.floor(Math.random() * 4);
    const previousSummary =
      typeof req.body?.previousSummary === "string"
        ? req.body.previousSummary
        : undefined;

    const { totalAmount, count, summaryText } =
      await buildDynamicExpenseSummaryWithSarvam(
        bills,
        variantIndex,
        previousSummary,
      );
    const localized = await translateSummaryWithMayura(
      summaryText,
      targetLanguage,
    );

    const payload: ExpenseSummaryResponse = {
      totalAmount,
      count,
      summaryText: localized.text,
      translationFallback: localized.translationFallback,
    };

    res.json(payload);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to generate expense summary";
    res.status(500).json({ error: message });
  }
});

app.post("/api/ask", async (req: Request, res: Response) => {
  try {
    const question =
      typeof req.body?.question === "string"
        ? req.body.question.trim().slice(0, 1000)
        : "";
    if (!question) {
      res.status(400).json({ error: "Please enter a question about your bills." });
      return;
    }
    const bills = Array.isArray(req.body?.bills)
      ? (req.body.bills as Bill[]).slice(0, 200)
      : [];
    const targetLanguage = normalizeLanguage(req.body?.targetLanguage);

    const { answer, usedFallback } = await askAboutBillsWithSarvam105B(
      question,
      bills,
    );
    const localized = await translateSummaryWithMayura(answer, targetLanguage);

    const payload: AskBillsResponse = {
      answer: localized.text,
      usedFallback,
      translationFallback: localized.translationFallback,
    };
    res.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to answer question";
    res.status(500).json({ error: message });
  }
});

app.post("/api/voice-expense", async (req: Request, res: Response) => {
  try {
    const transcript =
      typeof req.body?.transcript === "string"
        ? req.body.transcript.trim().slice(0, 1000)
        : "";
    if (!transcript) {
      res.status(400).json({
        error: "Please speak or enter an expense (e.g. 'Milk 35 rs aur Chips 20').",
      });
      return;
    }
    const targetLanguage = normalizeLanguage(req.body?.targetLanguage);

    const { bills, spokenConfirmation, usedFallback } =
      await parseVoiceExpenseWithSarvam105B(transcript);
    const localized = await translateSummaryWithMayura(
      spokenConfirmation,
      targetLanguage,
    );

    const payload: VoiceExpenseResponse = {
      bills: bills.map((b) => ({
        ...b,
        targetLanguage,
      })) as Bill[],
      spokenConfirmation: localized.text,
      usedFallback,
      translationFallback: localized.translationFallback,
    };
    res.json(payload);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to parse voice expense";
    res.status(500).json({ error: message });
  }
});

app.post(
  "/api/transcribe",
  (req: Request, res: Response, next: NextFunction) => {
    audioUpload.single("file")(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        res.status(400).json({
          error:
            err.code === "LIMIT_FILE_SIZE"
              ? "Audio clip is too large (max 10 MB)."
              : err.message,
        });
        return;
      }
      if (err instanceof Error) {
        res.status(400).json({ error: err.message });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Please upload an audio clip." });
        return;
      }
      const targetLanguage = normalizeLanguage(
        req.body?.targetLanguage ?? req.query?.targetLanguage,
      );
      const transcript = await transcribeSpeechWithSarvam(
        req.file.buffer,
        req.file.originalname || "voice.m4a",
        req.file.mimetype || "audio/m4a",
        targetLanguage,
      );
      res.json({ transcript });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to transcribe audio";
      res.status(500).json({ error: message });
    }
  },
);

app.get("/api/speak", async (req: Request, res: Response) => {
  const textParam = req.query.text;
  const text =
    typeof textParam === "string" && textParam.trim()
      ? textParam.trim().slice(0, 1500)
      : "Namaste! Abhi koi bill add nahi hua hai.";
  const lang = normalizeLanguage(req.query.lang);
  const speakerParam = req.query.speaker;
  const speaker =
    typeof speakerParam === "string" &&
    /^[a-z0-9_]{2,40}$/i.test(speakerParam.trim())
      ? speakerParam.trim()
      : "aparna_hi_customer";
  const paceParam = Number(req.query.pace);
  const pace =
    Number.isFinite(paceParam) && paceParam >= 0.5 && paceParam <= 2.0
      ? Number(paceParam.toFixed(2))
      : 0.98;

  const cacheKey = `${lang}:${speaker}:${pace}:${text}`;
  const cached = getCachedAudio(cacheKey);
  if (cached) {
    cacheHits += 1;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("X-Cache", "HIT");
    res.send(cached);
    return;
  }

  cacheMisses += 1;
  try {
    const sarvamResponse = await streamSpeechWithBulbul(
      text,
      lang,
      speaker,
      pace,
    );
    if (!sarvamResponse.ok || !sarvamResponse.body) {
      const errText = await sarvamResponse.text().catch(() => "");
      console.error("Sarvam TTS error:", sarvamResponse.status, errText);
      res.status(502).json({ error: "Speech synthesis failed." });
      return;
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("X-Cache", "MISS");

    const chunks: Buffer[] = [];
    const reader = sarvamResponse.body.getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      chunks.push(chunk);
      res.write(chunk);
    }

    res.end();
    setCachedAudio(cacheKey, Buffer.concat(chunks));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "TTS streaming failed";
    if (!res.headersSent) {
      res.status(500).json({ error: message });
    } else {
      res.end();
    }
  }
});

// Account-synced bills (protected by Clerk auth)
const SyncBillSchema = z
  .object({
    id: z.string().min(1),
    merchant: z.string(),
    item: z.string(),
    category: z.enum([
      "Utility",
      "Grocery",
      "Medical",
      "Shopping",
      "Rent",
      "Other",
    ]),
    amount: z.number().finite().nonnegative(),
    previousArrears: z.number().nullable(),
    currentCharges: z.number().nullable(),
    dueDate: z.string().nullable(),
    latePenalty: z.string().nullable(),
    hindiLine: z.string(),
  })
  .passthrough();

const SyncBillsBodySchema = z.object({
  bills: z.array(SyncBillSchema).max(500),
});

app.get("/api/bills", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req, res);
  if (!userId) return;
  try {
    const bills = await getUserBills(userId);
    res.json({ bills });
  } catch (error) {
    console.error("GET /api/bills failed:", error);
    res.status(500).json({ error: "Failed to load synced bills." });
  }
});

app.put("/api/bills", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req, res);
  if (!userId) return;
  const parsed = SyncBillsBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid bills payload. Expected { bills: Bill[] }.",
    });
    return;
  }
  try {
    const saved = await saveUserBills(userId, parsed.data.bills as Bill[]);
    res.json({ bills: saved });
  } catch (error) {
    console.error("PUT /api/bills failed:", error);
    res.status(500).json({ error: "Failed to sync bills." });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `KagazSaathi backend listening on http://0.0.0.0:${PORT} (LAN & localhost)`,
  );
  if (process.env.NODE_ENV === "production") {
    startKeepAlive(process.env.RENDER_EXTERNAL_URL || process.env.BACKEND_URL);
  }
});
