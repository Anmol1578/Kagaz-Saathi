# KagazSaathi

Voice-first bill & notice explainer, multi-bill expense tracker, and smart payment reminder app built for the **Sarvam Year-End Hackathon ("Save More Money" track)**.

Upload any bill, receipt, UPI screenshot, PDF, or notice — or speak daily expenses directly in Hindi/Hinglish (e.g. *"499 ka Subscription liya hai"*, *"1200 Wifi ka recharge kiya hai"*) — to extract exact amounts, ask natural questions about your spending, hear summaries in 5 Indian languages, schedule local payment reminders, and optionally sync across devices.

---

## Key Features

- **4-Model Sarvam AI Pipeline:** Vision/Document AI async OCR → Sarvam 105B structured extraction (Zod-validated) → Mayura colloquial translation (`hi-IN`, `ta-IN`, `te-IN`, `bn-IN`, `mr-IN`) → Bulbul v4-Flash streaming MP3 TTS (with English number pronunciation & 75-clip LRU cache).
- **Voice Expense Entry:** Circular mic button with continuous speech recognition (`hi-IN`–`mr-IN`) that splits multi-item spoken expenses into individual ledger entries.
- **Ask About My Bills:** Natural language Q&A in English, Hindi, or Hinglish (e.g. *"Which bill is due first?"*, *"konsa bill 10k se upper ka hai?"*) with instant spoken answers.
- **Save More Money Insights:** Late-fee avoidance counter, one-tap **Mark paid**, Before-vs-After notice breakdown, category breakdown, and **Export CSV** for family sharing.
- **Smart Payment Reminders:** Real ledger bills with inline calendar date & time scheduling (`expo-notifications`) plus a 5-second demo alert.
- **Guest Mode + Optional Cloud Sync:** Instant zero-wall **Guest mode** (stored locally via `AsyncStorage` + `Load sample month (3 bills)` demo) alongside **Clerk** authentication (Google OAuth + Email/Password) synced to **Supabase PostgreSQL via Prisma**.

---

## Architecture Flow (`oat-plum` + Sarvam AI)

```text
Bill Image / PDF / SMS / Manual / Spoken Expense
  → Sarvam Document AI v1 (Async OCR: /doc-ai/v1/job/parse → /status → /results)
  → Sarvam 105B (Zod-validated JSON + 3-tier total extraction fallback + Hinglish summary)
  → Mayura:v1 (Auto-detect → Hindi, Tamil, Telugu, Bengali, Marathi with fallback)
  → Bulbul:v4-flash (Streaming MP3 TTS, 75-clip bounded LRU cache, 0.9x/1.0x/1.15x pace)
  → Expense Tracker + Reminders (Guest AsyncStorage  |  Clerk + Prisma PostgreSQL Sync)
```

---

## Sarvam API Mapping

| Sarvam Model / API | Purpose | Implementation |
| :--- | :--- | :--- |
| **Document AI (`/doc-ai/v1/job/parse`)** | Async OCR for images & PDFs (`output_format: "md"`) | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Sarvam 105B (`/v2/chat/completions`)** | Bill JSON extraction, Ask AI Q&A, Voice Expense parsing, dynamic summaries | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Mayura (`mayura:v1`)** | Colloquial translation (`auto` → `ta-IN`, `te-IN`, `bn-IN`, `mr-IN`) | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Bulbul (`bulbul:v4-flash`)** | Streaming MP3 TTS (`aparna_hi_customer`) with bounded LRU cache | [`backend/src/server.ts`](./backend/src/server.ts) |

---

## Monorepo Structure

```text
Kagaz-Saathi/
├── backend/                  # Node.js + Express + TypeScript + Prisma (PostgreSQL)
│   ├── prisma/schema.prisma  # UserBill model for Clerk-authenticated cloud sync
│   └── src/
│       ├── server.ts         # Public Guest routes + Clerk-protected /api/bills routes
│       ├── types.ts          # Shared TypeScript interfaces
│       └── services/
│           ├── sarvam.ts     # Sarvam Vision, 105B, Mayura, Bulbul & deterministic fallbacks
│           ├── billsStore.ts # Prisma PostgreSQL store (getUserBills, saveUserBills)
│           └── sarvam.test.ts# Unit tests (5/5 passing)
└── mobile/                   # React Native + Expo SDK 58 + TypeScript (Expo Go & Web)
    ├── App.tsx               # Onboarding, Guest/Account isolation, ClerkProvider, sync
    ├── metro.config.js       # CommonJS package exports config for @clerk/expo on Web
    └── src/
        ├── screens/          # HomeScreen (Home, Ledger, Reminders, AI Pipeline, FAQ)
        ├── components/       # OnboardingAuthScreen, AuthModal, BillDetailModal, ManualBillModal, RemindersView, PipelineView, FaqSection, AudioWaveform, BackgroundPattern
        └── services/         # api.ts, audio.ts (expo-audio), notifications.ts, storage.ts, tokenCache.ts
```

---

## Backend API Endpoints

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Open (Guest) | Server status & TTS LRU cache telemetry |
| `POST /api/analyze` | Open (Guest) | OCR + structured extraction from image/PDF, raw text, or `sampleId` |
| `POST /api/expense-summary` | Open (Guest) | Pure-TS exact total + rotating conversational voice summary |
| `POST /api/ask` | Open (Guest) | Natural language Q&A over current bills (thresholds, due dates, categories) |
| `POST /api/voice-expense` | Open (Guest) | Splits multi-item spoken Hindi/Hinglish expenses into structured bills |
| `GET /api/speak` | Open (Guest) | Streams cached `audio/mpeg` from `bulbul:v4-flash` |
| `GET /api/bills` | Clerk (`Bearer`) | Fetches account-synced bills from PostgreSQL |
| `PUT /api/bills` | Clerk (`Bearer`) | Zod-validated transactional sync of account bills to PostgreSQL |

---

## Environment Variables

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/postgres"
SARVAM_API_KEY=
CLERK_SECRET_KEY=
CLERK_PUBLISHABLE_KEY=
PORT=3000
ALLOWED_ORIGINS=
```

### Mobile (`mobile/.env`)

Copy `mobile/.env.example` to `mobile/.env` (for Expo Go on a physical phone, replace `localhost` with your PC's local Wi-Fi IP):

```env
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=
EXPO_PUBLIC_API_URL=http://localhost:3000
```

---

## Setup, Test & Run

### 1. Backend API, Prisma & Unit Tests

```powershell
cd backend
npm install
npx prisma generate
npx prisma db push
npm test
npx tsc --noEmit
npm run dev
```

### 2. Mobile App (Expo SDK 58 — Expo Go & Web)

```powershell
cd mobile
npm install --legacy-peer-deps
npx tsc --noEmit
npx expo start --web
```

Or run `npx expo start -c` and scan the QR code with **Expo Go** (SDK 58) on your phone.
