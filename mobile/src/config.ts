import Constants from "expo-constants";
import { Platform } from "react-native";

function getExpoHostIp(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } })
      .manifest2?.extra?.expoGo?.debuggerHost ??
    null;
  if (!hostUri) return null;
  const host = hostUri.split(":")[0]?.trim();
  return host && host !== "localhost" && host !== "127.0.0.1" ? host : null;
}

function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/$/, "");
  const isLocalhostUrl =
    !envUrl ||
    envUrl.includes("://localhost") ||
    envUrl.includes("://127.0.0.1");

  if (Platform.OS === "web") {
    return envUrl || "http://localhost:3000";
  }

  // On native devices (Expo Go), never use localhost (it refers to the phone itself).
  if (!isLocalhostUrl && envUrl) {
    return envUrl;
  }

  const expoHostIp = getExpoHostIp();
  if (expoHostIp) {
    return `http://${expoHostIp}:3000`;
  }

  return Platform.OS === "android"
    ? "http://10.0.2.2:3000"
    : "http://localhost:3000";
}

export const API_BASE_URL = resolveApiBaseUrl();
