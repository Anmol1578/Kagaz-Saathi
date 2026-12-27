import cors from "cors";
import dotenv from "dotenv";
import express, { type Request, type Response } from "express";
import multer from "multer";
import {
  analyzeBillWithSarvam105B,
  extractDocumentText,
  SAMPLE_ELECTRICITY_BILL,
  streamSpeechWithBulbul,
  translateSummaryWithMayura,
} from "./services/sarvam.js";
import {
  SUPPORTED_LANGUAGES,
  type AnalyzeResponse,
  type SupportedLanguage,
} from "./types.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 3000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// In-memory audio cache keyed by `${lang}:${speaker}:${text}`
const audioCache = new Map<string, Buffer>();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

function normalizeLanguage(value: unknown): SupportedLanguage {
  if (
    typeof value === "string" &&
    SUPPORTED_LANGUAGES.includes(value as SupportedLanguage)
  ) {
    return value as SupportedLanguage;
  }
  return "hi-IN";
}

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    cachedClips: audioCache.size,
  });
});

app.post(
  "/api/analyze",
  upload.single("file"),
  async (req: Request, res: Response) => {
    try {
      const targetLanguage = normalizeLanguage(
        req.body?.targetLanguage ?? req.query?.targetLanguage,
      );

      let extractedText = "";
      let ocrFallback = false;

      if (req.file) {
        const ocrResult = await extractDocumentText(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype,
        );
        extractedText = ocrResult.text;
        ocrFallback = ocrResult.usedFallback;
      } else if (
        typeof req.body?.rawText === "string" &&
        req.body.rawText.trim()
      ) {
        extractedText = req.body.rawText.trim();
      } else {
        extractedText = SAMPLE_ELECTRICITY_BILL;
        ocrFallback = true;
      }

      const { analysis, usedFallback: llmFallback } =
        await analyzeBillWithSarvam105B(extractedText);

      const localizedSummary = await translateSummaryWithMayura(
        analysis.hindiSummary,
        targetLanguage,
      );

      const payload: AnalyzeResponse = {
        ...analysis,
        hindiSummary: localizedSummary,
        targetLanguage,
        extractedText,
        pipelineMode: ocrFallback || llmFallback ? "fallback" : "live",
      };

      res.json(payload);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to analyze bill";
      res.status(500).json({ error: message });
    }
  },
);

app.get("/api/speak", async (req: Request, res: Response) => {
  const textParam = req.query.text;
  const text =
    typeof textParam === "string" && textParam.trim()
      ? textParam.trim()
      : "नमस्ते! आपका बिजली का bill 4,200 रुपये है।";
  const lang = normalizeLanguage(req.query.lang);
  const speakerParam = req.query.speaker;
  const speaker =
    typeof speakerParam === "string" && speakerParam.trim()
      ? speakerParam.trim()
      : "aparna_hi_customer";

  const cacheKey = `${lang}:${speaker}:${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) {
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("X-Cache", "HIT");
    res.send(cached);
    return;
  }

  try {
    const sarvamResponse = await streamSpeechWithBulbul(text, lang, speaker);
    if (!sarvamResponse.ok || !sarvamResponse.body) {
      const errText = await sarvamResponse.text();
      res.status(sarvamResponse.status || 502).send(errText);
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
    audioCache.set(cacheKey, Buffer.concat(chunks));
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

app.listen(port, () => {
  console.log(`KagazSaathi backend listening on http://localhost:${port}`);
});
