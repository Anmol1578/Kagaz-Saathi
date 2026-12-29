# KagazSaathi

**Voice-first Indian bill & notice explainer, expense tracker, and smart payment reminder workspace** built for the **Sarvam Year-End Hackathon ("Save More Money" track)**.

- **Live Web App (Vercel):** https://kagaz-saathi-iota.vercel.app

### At a Glance (For Judges)

- **Track:** Save More Money
- **What it does:** Voice-first bill explainer, multi-bill expense tracker, and smart payment reminder app in 5 Indian languages.
- **Sarvam products used:** **Sarvam Vision** (Document AI OCR), **`sarvam-105b`**, **Mayura** (`mayura:v1`), **`bulbul:v4-flash`** (TTS), and **Saaras** (`saaras:v4` STT).
- **How to run it:** See [Local Setup & Verification](#local-setup--verification) below (`backend/.env.example` + `mobile/.env.example`).

> Upload any bill, receipt, UPI screenshot, PDF, or notice — or just speak daily expenses in Hindi/Hinglish (e.g., _"Milk 36 ka, Biscuit 10 ka"_ or _"499 ka Subscription liya hai"_) — to extract exact amounts, ask natural questions about your spending, hear crisp summaries in **5 Indian languages**, schedule **AM/PM payment reminders**, and optionally sync across devices.

---

## Why KagazSaathi?

Millions of Indian households receive utility bills, bank notices, society invoices, and receipts in dense English or regional formats, leading to missed due dates and avoidable late fees. **KagazSaathi** turns any paper bill or spoken expense into:

1. **Clear local-language explanations** you can **listen to** hands-free.
2. **Exact rupee tracking** across bills, categories, and monthly budgets.
3. **Actionable payment reminders** that prevent late penalties.

---

## Judge Quick-Test (Zero Friction)

> _Note: If the very first request takes a few seconds, the Render backend is just waking up from cold start._

1. **Instant Guest Mode:** Tap **`Continue as Guest (Instant Demo)`** — no sign-up required.
2. **Load Sample Month:** Tap **`Load sample month (3 bills)`** to populate Electricity, Grocery, and Pharmacy bills with due dates and late-fee alerts.
3. **Listen & Ask:** Tap **`Listen in Hindi`** (or switch to Tamil, Telugu, Bengali, or Marathi) and ask _"Which bill is due first?"_ or _"konsa bill 4000 se upar hai?"_.
4. **Hands-Free Voice Entry:** Tap the circular **`Speak daily expense`** mic button, say _"Chai 20 ka, Auto 60 ka"_, and watch it auto-stop, parse, add to the ledger, and speak confirmation.
5. **Smart Reminders:** Open **Reminders**, tap **`Remind`** on any bill, pick a date & **12-hour AM/PM** time, and verify live **`Active`** / **`Delivered`** status sync in both Reminders and **Recorded Bills & Notices**.

---

## 5-Model Sarvam AI Pipeline

```mermaid
flowchart LR
  A["Bill Photo / PDF / Text / Voice"] --> B["Document AI OCR\n(/doc-ai/v1/job/parse)"]
  A --> S["Saaras v4 STT\n(/speech-to-text · codemix)"]
  B --> C["Sarvam 105B\n(/v2/chat/completions)"]
  S --> C
  C --> D["Mayura v1 Translation\n(hi / ta / te / bn / mr)"]
  D --> E["Bulbul v4-Flash TTS\n(/text-to-speech/stream · LRU Cache)"]
  C --> F["Ledger + Reminders\n(Guest AsyncStorage | Clerk + Prisma PostgreSQL)"]
```

| Sarvam Model / API                       | Purpose                                                                                                                                   | Implementation                                                       |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| **Document AI (`/doc-ai/v1/job/parse`)** | Async OCR for camera photos, images (`.jpg`, `.png`, `.webp`, `.heic`), and PDFs (`output_format: "md"`)                                  | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Saaras (`saaras:v4`)**                 | Code-mixed (`mode: "codemix"`) speech-to-text for Expo Go native voice recording                                                          | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Sarvam 105B (`/v2/chat/completions`)** | Zod-validated bill extraction, multi-item voice parsing, Ask AI Q&A, 22-tone summaries (`enable_thinking: false`, `LLM_TIMEOUT_MS = 20s`) | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Mayura (`mayura:v1`)**                 | Colloquial translation (`auto` → Hindi, Tamil, Telugu, Bengali, Marathi) with safe fallback                                               | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Bulbul (`bulbul:v4-flash`)**           | Streaming MP3 TTS (`aparna_hi_customer`, English number pronunciation, `0.9x`/`1x`/`1.15x` pace, 75-clip LRU cache)                       | [`backend/src/server.ts`](./backend/src/server.ts)                   |

> **Reliability & Fallbacks:** Structured outputs from `sarvam-105b` are Zod-validated with a strict 20s timeout (`LLM_TIMEOUT_MS = 20s`), Mayura translation degrades safely to source text on failure, and TTS audio is served from an in-memory 75-clip LRU cache.

---

## Core Capabilities

- **Every Bill Type Supported:** Camera capture (`Take photo`), file upload (`Upload bill / PDF`, up to 20 MB across JPG/PNG/WebP/HEIC/PDF/TXT), SMS/notice paste, manual entry, and 3 demo bills.
- **Hands-Free Voice Entry, Q&A & 22-Tone Summaries:** One-tap mic button with automatic silence stop (`expo-audio` + `saaras:v4` on Expo Go; synchronous user-gesture Web Speech API with `resultIndex` deduplication and granular browser permission guidance on Chrome/Safari). **Listen** reads only unpaid bills across **22 rotating calm Hinglish tones** (plus **22 celebratory lines** when `₹0` is pending) without repeating `"Voice Entry"` or `"aur"`.
- **Professional Calendar & 12h AM/PM Reminders:** Custom month calendar + 1-minute precision Hour/Min + **AM/PM** picker, Android high-priority notification channel + Web timer/notification fallback, and real-time **`Active`** / **`Delivered`** / **`×` Cancel** state synced with the ledger.
- **Save More Money Insights:** Live **Pending to pay** hero readout with green **`paid`** badge, late-fee avoidance counter, one-tap **Mark paid**, category breakdown, monthly budget meter, and **Export CSV**.
- **Isolated Guest Mode + Cloud Sync + Instant Hydration:** Synchronous Web storage hydration (zero `₹0` or onboarding flash on refresh); Guest mode stays strictly on-device (`AsyncStorage`) and never merges into signed-in accounts; **Clerk** auth syncs bills to **PostgreSQL via Prisma** with ID deduplication.
- **Production Hardening:** Per-IP API rate limiting (`120 req/min`), security headers (`nosniff`, `DENY`, `no-referrer`), bounded request/payload sizes, and sanitized upstream/DB errors.

---

## Monorepo Structure

```text
Kagaz-Saathi/
├── .github/workflows/
│   └── keep-alive.yml            # Free 14-min cron keeping Render backend warm
├── backend/                      # Node.js + Express + TypeScript + Prisma (Render)
│   ├── prisma/schema.prisma      # UserBill model (PostgreSQL / Supabase)
│   ├── .env.example              # PORT, DATABASE_URL, SARVAM_API_KEY, CLERK_*, FRONTEND_URL
│   └── src/
│       ├── server.ts             # Production CORS, Clerk auth for /api/bills, open Guest routes
│       ├── types.ts              # Shared Bill & API types
│       └── services/
│           ├── sarvam.ts         # Sarvam Vision, Saaras v4, 105B, Mayura, Bulbul & fallbacks
│           ├── billsStore.ts     # Prisma PostgreSQL store (getUserBills, saveUserBills)
│           └── sarvam.test.ts    # Unit tests (5/5 passing)
└── mobile/                       # Expo SDK 58 + React Native + Expo Web SPA (Vercel)
    ├── App.tsx                   # Onboarding/Auth gate, synchronous Web hydration, ClerkProvider, sync
    ├── app.json                  # Expo SDK 58 config, scheme "kagazsaathi", custom icon/favicon & web metadata
    ├── assets/                   # Custom origami bird logos, transparent 512x512 icon & 64x64 favicon
    ├── vercel.json               # Vercel SPA build (npx expo export -p web -> dist) & rewrites
    ├── .env.example              # EXPO_PUBLIC_API_URL, EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY
    └── src/
        ├── config.ts             # Production API URL + Expo Go LAN hostUri fallback
        ├── screens/
        │   └── HomeScreen.tsx    # Responsive Overview, Ledger, Reminders, AI Pipeline & FAQ
        ├── components/
        │   ├── OnboardingAuthScreen.tsx
        │   ├── AuthModal.tsx
        │   ├── DateTimePickerModal.tsx
        │   ├── RemindersView.tsx
        │   ├── BillDetailModal.tsx
        │   ├── ManualBillModal.tsx
        │   ├── PipelineView.tsx
        │   ├── FaqSection.tsx
        │   ├── AudioWaveform.tsx
        │   └── BackgroundPattern.tsx
        └── services/
            ├── api.ts            # Typed fetch + multipart file/audio upload clients
            ├── audio.ts          # Cross-platform Bulbul playback (expo-audio + Web Audio)
            ├── notifications.ts  # Local push alerts (Android channel + Web fallback)
            ├── storage.ts        # AsyncStorage ledger, duplicate detection, preferences
            └── tokenCache.ts     # expo-secure-store token cache (native)
```

---

## Backend API Endpoints

| Method & Path               | Auth             | Purpose                                                                 |
| :-------------------------- | :--------------- | :---------------------------------------------------------------------- |
| `GET /api/health`           | Open             | Render health check + timestamp + TTS LRU cache stats (`200 OK`)        |
| `POST /api/analyze`         | Open (Guest)     | OCR + structured extraction from image/PDF/text, raw SMS, or `sampleId` |
| `POST /api/transcribe`      | Open (Guest)     | Audio file transcription via Sarvam `saaras:v4` (`mode: "codemix"`)     |
| `POST /api/voice-expense`   | Open (Guest)     | Splits spoken Hindi/Hinglish expenses into structured bill entries      |
| `POST /api/expense-summary` | Open (Guest)     | Exact INR total + rotating conversational summary                       |
| `POST /api/ask`             | Open (Guest)     | Natural language Q&A over current bills                                 |
| `GET /api/speak`            | Open (Guest)     | Streams cached `audio/mpeg` from `bulbul:v4-flash`                      |
| `GET /api/bills`            | Clerk (`Bearer`) | Fetches account-synced bills from PostgreSQL                            |
| `PUT /api/bills`            | Clerk (`Bearer`) | Zod-validated sync of account bills to PostgreSQL                       |

---

## Local Setup & Verification

### 1. Backend (`/backend`)

```powershell
cd backend
cp .env.example .env   # Fill SARVAM_API_KEY, DATABASE_URL, CLERK_*
npm install
npx prisma generate
npx prisma db push
npm test               # Runs 5 unit tests
npx tsc --noEmit       # TypeScript verification
npm run dev            # Starts http://0.0.0.0:3000
```

### 2. Mobile & Web (`/mobile`)

```powershell
cd mobile
cp .env.example .env   # Fill EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY & EXPO_PUBLIC_API_URL
npm install
npx tsc --noEmit       # TypeScript verification
npx expo start -c      # Press 'w' for Web or scan QR with Expo Go (SDK 58)
```

---

## Production Deployment

- **Backend (Render):**
  - Root directory: `backend`
  - Build command: `npm install && npm run build` (`prisma generate && tsc`)
  - Start command: `npm start` (`node dist/server.js`)
  - Env vars: `NODE_ENV=production`, `DATABASE_URL`, `SARVAM_API_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `FRONTEND_URL`
  - Keep-alive: [`.github/workflows/keep-alive.yml`](./.github/workflows/keep-alive.yml) pings `/api/health` every 14 minutes.
- **Web SPA (Vercel):**
  - Root directory: `mobile`
  - Configured via [`mobile/vercel.json`](./mobile/vercel.json) (`npx expo export -p web` → `dist`, SPA rewrite `/:path* -> /`)
  - Env vars: `EXPO_PUBLIC_API_URL` (Render URL), `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`
