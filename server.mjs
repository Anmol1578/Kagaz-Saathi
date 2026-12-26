import http from "node:http";

const API_KEY = process.env.SARVAM_API_KEY;
if (!API_KEY) {
  console.error("Run: $env:SARVAM_API_KEY='your_key'; node server.mjs");
  process.exit(1);
}

const SAMPLE_NOTICE = `ELECTRICITY BOARD FINAL NOTICE
Consumer No: UP-8849201
Previous Arrears: Rs. 1,200 | Current Charges: Rs. 3,000
Total Payable: Rs. 4,200.00
Due Date: 05-01-2027. Late surcharge of 5% applies after due date.
Non-payment may result in disconnection without further notice.`;

const HINDI_REMINDER =
  "नमस्ते! यह आपका बिजली का final notice है। आपका पिछला बकाया 1,200 रुपये और इस महीने का bill 3,000 रुपये है, यानी कुल 4,200 रुपये देने हैं। आखिरी तारीख 5 January है। समय पर payment नहीं हुआ तो 5 percent late surcharge लगेगा। मैंने 3 January का reminder set कर दिया है।";

const audioCache = new Map();

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>KagazSaathi — Voice Document Explainer</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      min-height: 100vh;
      background: #0b1120;
      color: #f8fafc;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 32px 24px;
    }
    .header { width: 100%; max-width: 940px; margin-bottom: 26px; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .brand { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
    .brand h1 { font-size: 32px; font-weight: 700; letter-spacing: -0.02em; }
    .brand span { font-size: 17px; font-weight: 500; color: #cbd5e1; }
    .pill { font-size: 15px; font-weight: 600; color: #fdba74; background: rgba(249, 115, 22, 0.14); border: 1px solid rgba(249, 115, 22, 0.35); padding: 8px 16px; border-radius: 999px; }

    .grid {
      width: 100%;
      max-width: 940px;
      display: grid;
      grid-template-columns: 1fr 1.15fr;
      gap: 20px;
    }

    /* Left: Realistic paper bill */
    .paper {
      background: #f8fafc;
      color: #0f172a;
      border-radius: 14px;
      padding: 22px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.35);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .paper-top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 14px; }
    .paper-tag { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #dc2626; background: #fee2e2; padding: 4px 8px; border-radius: 6px; }
    .paper-title { font-size: 15px; font-weight: 700; color: #1e293b; }
    .row { display: flex; justify-content: space-between; font-size: 13.5px; padding: 7px 0; border-bottom: 1px dashed #e2e8f0; color: #334155; }
    .row strong { color: #0f172a; }
    .row.total { border-bottom: none; border-top: 2px solid #cbd5e1; margin-top: 6px; padding-top: 10px; font-size: 15px; font-weight: 700; color: #0f172a; }
    .fine-print { margin-top: 14px; font-size: 12px; color: #64748b; line-height: 1.5; background: #f1f5f9; padding: 10px 12px; border-radius: 8px; }

    /* Right: Sarvam Hindi explainer */
    .panel {
      background: #111a2e;
      border: 1px solid #23324d;
      border-radius: 14px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.35);
    }
    .panel-label { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; }
    .hindi-box {
      background: #0b1120;
      border-left: 3px solid #f97316;
      padding: 14px 16px;
      border-radius: 8px;
      font-size: 15.5px;
      line-height: 1.6;
      color: #fde68a;
    }
    button {
      background: #f97316;
      color: #fff;
      border: none;
      padding: 13px 20px;
      border-radius: 10px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s;
    }
    button:hover { background: #ea580c; }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .meta { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: #94a3b8; }
    .badge { display: none; font-size: 12.5px; color: #86efac; background: rgba(34, 197, 94, 0.14); border: 1px solid rgba(34, 197, 94, 0.35); padding: 6px 10px; border-radius: 8px; }
    audio { width: 100%; height: 38px; border-radius: 8px; filter: invert(0.92) hue-rotate(180deg); opacity: 0.9; }
    @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <h1>KagazSaathi</h1>
      <span>English Notices &rarr; Hindi Voice Reminders</span>
    </div>
    <div class="pill">Powered by Sarvam bulbul:v4-flash</div>
  </div>

  <div class="grid">
    <div class="paper">
      <div>
        <div class="paper-top">
          <div class="paper-title">Electricity Board Notice</div>
          <div class="paper-tag">Final Notice</div>
        </div>
        <div class="row"><span>Consumer No.</span><strong>UP-8849201</strong></div>
        <div class="row"><span>Previous Arrears</span><strong>₹1,200.00</strong></div>
        <div class="row"><span>Current Charges</span><strong>₹3,000.00</strong></div>
        <div class="row"><span>Due Date</span><strong>05 Jan 2027</strong></div>
        <div class="row total"><span>Total Payable</span><span>₹4,200.00</span></div>
      </div>
      <div class="fine-print">
        Late surcharge of 5% applies after the due date. Non-payment may result in disconnection without further notice.
      </div>
    </div>

    <div class="panel">
      <div class="panel-label">Plain Hindi Explanation &amp; Reminder</div>
      <div class="hindi-box" id="summary">${HINDI_REMINDER}</div>
      <button id="playBtn">Explain &amp; Play Hindi Reminder</button>
      <div class="meta">
        <span id="status">Ready to stream voice</span>
        <span id="badge" class="badge">Reminder set: 3 Jan 2027</span>
      </div>
      <audio id="player" controls></audio>
    </div>
  </div>

  <script>
    const btn = document.getElementById("playBtn");
    const status = document.getElementById("status");
    const badge = document.getElementById("badge");
    const player = document.getElementById("player");

    btn.onclick = () => {
      const text = encodeURIComponent(document.getElementById("summary").textContent);
      btn.disabled = true;
      status.textContent = "Streaming Hindi voice...";
      player.src = "/api/speak?text=" + text;
      player.play()
        .then(() => {
          badge.style.display = "inline-block";
          status.textContent = "Playing Hindi reminder";
        })
        .catch((err) => {
          status.textContent = "Playback error: " + err.message;
        })
        .finally(() => {
          btn.disabled = false;
        });
    };
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost:3000");

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(HTML);
  }

  if (req.method === "GET" && url.pathname === "/api/speak") {
    const text = url.searchParams.get("text") || HINDI_REMINDER;

    if (audioCache.has(text)) {
      res.writeHead(200, { "Content-Type": "audio/mpeg" });
      return res.end(audioCache.get(text));
    }

    try {
      const apiRes = await fetch(
        "https://api.sarvam.ai/text-to-speech/stream",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "api-subscription-key": API_KEY,
          },
          body: JSON.stringify({
            text,
            target_language_code: "hi-IN",
            model: "bulbul:v4-flash",
            speaker: "aparna_hi_customer",
            output_audio_codec: "mp3",
            pace: 0.98,
          }),
        },
      );

      if (!apiRes.ok) {
        const errText = await apiRes.text();
        res.writeHead(apiRes.status, { "Content-Type": "text/plain" });
        return res.end(errText);
      }

      const chunks = [];
      res.writeHead(200, { "Content-Type": "audio/mpeg" });

      for await (const chunk of apiRes.body) {
        chunks.push(chunk);
        res.write(chunk);
      }
      res.end();
      audioCache.set(text, Buffer.concat(chunks));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(err.message);
    }
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

server.listen(3000, () =>
  console.log("KagazSaathi live at http://localhost:3000"),
);
