# KagazSaathi

Voice-first document explainer and action tracker for Indian families.

## Problem
Millions of Indian households receive bank notices, electricity/gas bills, insurance letters, rental agreements, and medical prescriptions in dense English or unfamiliar regional languages. Important due dates get missed, leading to late penalties or service disconnections.

## What It Does
KagazSaathi turns dense official notices into plain-language spoken reminders with clear amounts, deadlines, and action steps.

### Current Prototype (Checkpoint 2)
- Displays an electricity board final notice (`₹4,200.00` due `05 Jan 2027`).
- Converts it into a plain Hindi/Hinglish explanation and reminder.
- Streams natural Hindi speech via **Sarvam `bulbul:v4-flash`** (`/text-to-speech/stream`) directly to the browser `<audio>` player, with in-memory caching for instant replay.

### Planned Sarvam Pipeline
1. **Sarvam Vision / Document AI** — Extract text, tables, and handwriting from uploaded photos/PDFs.
2. **Sarvam 105B** — Summarize into plain-language action items and deadlines.
3. **Mayura** — Translate into the user's preferred Indian language.
4. **Bulbul v4 Flash** — Read the summary aloud naturally.

## Prerequisites
- Node.js `>= 20.6.0` (uses built-in `node:http`, `fetch`, and `--env-file`)
- A Sarvam AI API key

## Quick Start
1. Copy `.env.example` to `.env` and add your API key:
   ```powershell
   Copy-Item .env.example .env
   ```
   ```env
   SARVAM_API_KEY=your_sarvam_api_key_here
   ```
2. Start the server:
   ```powershell
   npm start
   ```
   *(Or directly: `node --env-file=.env server.mjs`)*
3. Open `http://localhost:3000` and click **Explain & Play Hindi Reminder**.
