# Kagaz-Saathi

Voice-first mobile app and backend API that turns dense English bills, bank notices, and utility letters into plain Hindi/regional voice explanations and scheduled payment reminders — built for the **Sarvam Year-End Hackathon (Save More Money track)**.

## Architecture Flow

```text
Image / PDF
  → Sarvam Vision / Document AI (OCR)
  → Sarvam 105B (Strict JSON extraction + Hindi/Hinglish summary)
  → Mayura Translate (hi-IN, ta-IN, te-IN, bn-IN, mr-IN)
  → Bulbul v4 Flash (Streaming MP3 TTS with in-memory cache)
  → Expo Notifications + AsyncStorage (Scheduled reminders & late-fee savings tracker)
```

## Monorepo Structure

- [`backend/`](./backend) — Node.js + Express + TypeScript API server (`/api/analyze`, `/api/speak`, `/api/health`)
- [`mobile/`](./mobile) — React Native + Expo + TypeScript mobile app (Scan, Breakdown & Voice Player, Saved Reminders)
- [`server.mjs`](./server.mjs) — Standalone Checkpoint 2 single-file web demo

## Environment Variables

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:

```env
SARVAM_API_KEY=your_sarvam_api_key_here
PORT=3000
```

### Mobile (`mobile/.env`, optional)

Defaults to `http://localhost:3000` (or `http://10.0.2.2:3000` on Android emulator). For a physical device on the same Wi-Fi, set:

```env
EXPO_PUBLIC_API_URL=http://<your-local-ip>:3000
```

## Setup & Run

### 1. Backend API

```powershell
cd backend
npm install
npm run typecheck
npm run dev
```

Verify health: `GET http://localhost:3000/api/health`

### 2. Mobile App (Expo)

```powershell
cd mobile
npm install
npm run typecheck
npm start
```

Open in Expo Go, Android Emulator, or iOS Simulator. Use **"Try Sample Electricity Bill"** on the Home tab for an instant end-to-end demo without a physical bill.
