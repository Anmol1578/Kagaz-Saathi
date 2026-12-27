import { Platform } from "react-native";

// For Expo Go on a physical phone, set EXPO_PUBLIC_API_URL in mobile/.env
// to your PC's local Wi-Fi IP, e.g.:
// EXPO_PUBLIC_API_URL=http://192.168.1.42:3000
const DEFAULT_API_URL =
  Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://localhost:3000";

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") || DEFAULT_API_URL;
