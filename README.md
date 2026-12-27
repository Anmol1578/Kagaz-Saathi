# KagazSaathi

Voice-first document explainer, multi-bill expense tracker, and smart payment reminder app built for the **Sarvam Year-End Hackathon ("Save More Money" track)**.

Upload any English bill, UPI receipt, order summary, or notice — or add expenses manually — to extract structured details, track your spending against a monthly budget, hear your total or individual bills spoken in Hindi/regional languages, and schedule local payment reminders.

## Architecture Flow (`oat-plum` + Sarvam AI)

```text
Screenshot / PDF / Pasted Text / Manual Entry
  → Sarvam Vision / Document AI (OCR, 15s timeout, 10MB MIME-validated)
  → Sarvam 105B (Zod-validated strict JSON + Hindi/Hinglish explanation)
  → Mayura Translate (hi-IN, ta-IN, te-IN, bn-IN, mr-IN with graceful fallback)
  → Bulbul:v4-flash (Streaming MP3 TTS with bounded LRU cache & 0.9x/1.0x/1.15x pace)
  → Expense Concierge + Reminders (AsyncStorage, Undo, Duplicate Detection, Expo Notifications)
```

## Sarvam API Mapping

| Sarvam Model / API | Purpose | File |
| :--- | :--- | :--- |
| **Document AI (`/doc-ai/v1/job/parse`)** | Extracts text from uploaded images & PDFs | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Sarvam 105B (`/v2/chat/completions`)** | Structured JSON extraction + Hinglish summary | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Mayura (`mayura:v1`)** | Colloquial translation to Tamil, Telugu, Bengali, Marathi | [`backend/src/services/sarvam.ts`](./backend/src/services/sarvam.ts) |
| **Bulbul (`bulbul:v4-flash`)** | Streaming MP3 TTS with bounded LRU cache | [`backend/src/server.ts`](./backend/src/server.ts) |

## Monorepo Structure

- [`backend/`](./backend) — Node.js + Express + TypeScript API server (`/api/health`, `/api/analyze`, `/api/expense-summary`, `/api/speak`)
- [`mobile/`](./mobile) — React Native + Expo + TypeScript app (works in Expo Go & Expo Web)

## Environment Variables

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:

```env
SARVAM_API_KEY=your_sarvam_api_key_here
PORT=3000
ALLOWED_ORIGINS=
```

### Mobile (`mobile/.env`, optional)

Defaults to `http://localhost:3000` on web/iOS and `http://10.0.2.2:3000` on Android emulator.
For **Expo Go on a physical phone** (same Wi-Fi), create `mobile/.env`:

```env
EXPO_PUBLIC_API_URL=http://<YOUR_PC_LOCAL_IP>:3000
```

## Setup, Test & Run

### 1. Backend API & Unit Tests

```powershell
cd backend
npm install
npm test
npx tsc --noEmit
npm run dev
```

Verify health & cache telemetry: `GET http://localhost:3000/api/health`

### 2. Mobile App (Expo Go & Web)

```powershell
cd mobile
npm install
npx tsc --noEmit
npx expo start --web
```

Or run `npx expo start` and scan the QR code with **Expo Go** on your phone.
