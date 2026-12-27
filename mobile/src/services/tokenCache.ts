import type { TokenCache } from "@clerk/expo";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const nativeTokenCache: TokenCache = {
  async getToken(key: string) {
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async saveToken(key: string, value: string) {
    try {
      await SecureStore.setItemAsync(key, value);
    } catch {
      // Ignore SecureStore write errors
    }
  },
  async clearToken(key: string) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // Ignore SecureStore delete errors
    }
  },
};

export const tokenCache: TokenCache | undefined =
  Platform.OS !== "web" ? nativeTokenCache : undefined;
