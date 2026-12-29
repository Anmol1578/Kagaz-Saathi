import http from "node:http";
import https from "node:https";

const KEEP_ALIVE_INTERVAL_MS = 14 * 60 * 1000;

/**
 * Schedules a lightweight self-ping to `/health` every 14 minutes
 * to keep Render free-tier instances warm without external cron jobs.
 */
export function startKeepAlive(rawBaseUrl?: string): void {
  const baseUrl = rawBaseUrl?.trim().replace(/\/+$/, "");
  if (!baseUrl) {
    console.log("[KeepAlive] Skipped: no RENDER_EXTERNAL_URL or BACKEND_URL configured.");
    return;
  }

  const targetUrl = baseUrl.endsWith("/health") ? baseUrl : `${baseUrl}/health`;
  const client = targetUrl.startsWith("http://") ? http : https;

  console.log(`[KeepAlive] Self-ping scheduled every 14m -> ${targetUrl}`);

  const ping = () => {
    const req = client.get(targetUrl, (res) => {
      res.resume();
      const status = res.statusCode ?? 0;
      if (status >= 200 && status < 300) {
        console.log(`[KeepAlive] Ping OK (${status})`);
      } else {
        console.warn(`[KeepAlive] Ping failed (${status})`);
      }
    });

    req.setTimeout(15_000, () => {
      req.destroy(new Error("Request timed out"));
    });

    req.on("error", (err) => {
      console.warn(
        `[KeepAlive] Ping error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  };

  const timer = setInterval(ping, KEEP_ALIVE_INTERVAL_MS);
  timer.unref();
}
