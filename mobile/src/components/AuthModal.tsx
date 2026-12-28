import { useSignIn, useSignUp } from "@clerk/expo";
import { useSSO } from "@clerk/expo/experimental";
import { Ionicons } from "@expo/vector-icons";
import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";

WebBrowser.maybeCompleteAuthSession();

interface AuthModalProps {
  visible: boolean;
  clerkEnabled: boolean;
  onClose: () => void;
}

function extractClerkError(err: unknown): string {
  if (err && typeof err === "object" && "errors" in err) {
    const errors = (
      err as { errors?: Array<{ longMessage?: string; message?: string }> }
    ).errors;
    const first = errors?.[0];
    if (first?.longMessage) return first.longMessage;
    if (first?.message) return first.message;
  }
  return err instanceof Error
    ? err.message
    : "Authentication failed. Please try again.";
}

function ClerkAuthForm({ onClose }: { onClose: () => void }) {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { startSSOFlow } = useSSO();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleOAuth() {
    setBusy(true);
    setError(null);
    const redirectUrl = AuthSession.makeRedirectUri({
      path: "oauth-native-callback",
    });
    try {
      if (Platform.OS === "android") {
        await WebBrowser.warmUpAsync().catch(() => {});
      }
      const { createdSessionId, authSessionResult, signIn: ssoSignIn, signUp: ssoSignUp } =
        await startSSOFlow({
          strategy: "oauth_google",
          redirectUrl,
        });
      if (createdSessionId) {
        onClose();
      } else {
        const status = ssoSignUp?.status ?? ssoSignIn?.status;
        console.warn("Clerk Google SSO did not complete", {
          redirectUrl,
          authSessionResult,
          status,
        });
        setError(
          status
            ? `Google sign-in incomplete (${status}).`
            : `Google sign-in did not redirect back (${redirectUrl}). Ensure this URL is in Clerk Native Redirect URLs.`,
        );
      }
    } catch (err) {
      console.error("Clerk Google SSO error:", err);
      setError(extractClerkError(err));
    } finally {
      if (Platform.OS === "android") {
        void WebBrowser.coolDownAsync().catch(() => {});
      }
      setBusy(false);
    }
  }

  async function handleSignIn() {
    if (!signIn) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError("Please enter both email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: signInErr } = await signIn.password({
        emailAddress: cleanEmail,
        password,
      });
      if (signInErr) {
        setError(extractClerkError(signInErr));
        return;
      }
      if (signIn.status === "complete") {
        await signIn.finalize();
        onClose();
      } else {
        setError("Additional verification is required for this account.");
      }
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignUp() {
    if (!signUp) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError("Please enter your email and a password.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: signUpErr } = await signUp.password({
        emailAddress: cleanEmail,
        password,
      });
      if (signUpErr) {
        setError(extractClerkError(signUpErr));
        return;
      }
      const { error: sendErr } = await signUp.verifications.sendEmailCode();
      if (sendErr) {
        setError(extractClerkError(sendErr));
        return;
      }
      setPendingVerification(true);
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyCode() {
    if (!signUp) return;
    if (!code.trim()) {
      setError("Enter the 6-digit verification code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: verifyErr } = await signUp.verifications.verifyEmailCode({
        code: code.trim(),
      });
      if (verifyErr) {
        setError(extractClerkError(verifyErr));
        return;
      }
      if (signUp.status === "complete") {
        await signUp.finalize();
        onClose();
      } else {
        setError("Verification incomplete. Please check the code.");
      }
    } catch (err) {
      setError(extractClerkError(err));
    } finally {
      setBusy(false);
    }
  }

  if (pendingVerification) {
    return (
      <View style={styles.formGap}>
        <Text style={styles.helperText}>
          We sent a verification code to{" "}
          <Text style={styles.boldText}>{email.trim()}</Text>.
        </Text>

        <View style={styles.field}>
          <Text style={styles.label}>Verification Code</Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            placeholder="Enter 6-digit code"
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        <Pressable
          disabled={busy}
          onPress={() => void handleVerifyCode()}
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={COLORS.accentInk} />
          ) : (
            <Text style={styles.primaryBtnText}>Verify & continue</Text>
          )}
        </Pressable>

        <Pressable onPress={() => setPendingVerification(false)}>
          <Text style={styles.switchLink}>← Back to sign up</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.formGap}>
      <Pressable
        disabled={busy}
        onPress={() => void handleGoogleOAuth()}
        style={({ pressed }) => [styles.oauthBtn, pressed && styles.pressed]}
      >
        <Ionicons name="logo-google" size={16} color={COLORS.ink} />
        <Text style={styles.oauthBtnText}>Continue with Google</Text>
      </Pressable>

      <View style={styles.orRow}>
        <View style={styles.orLine} />
        <Text style={styles.orText}>or</Text>
        <View style={styles.orLine} />
      </View>

      <View style={styles.modeRow}>
        <Pressable
          onPress={() => {
            setMode("signin");
            setError(null);
          }}
          style={[styles.modePill, mode === "signin" && styles.modePillActive]}
        >
          <Text
            style={[
              styles.modeText,
              mode === "signin" && styles.modeTextActive,
            ]}
          >
            Sign in
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setMode("signup");
            setError(null);
          }}
          style={[styles.modePill, mode === "signup" && styles.modePillActive]}
        >
          <Text
            style={[
              styles.modeText,
              mode === "signup" && styles.modeTextActive,
            ]}
          >
            Create account
          </Text>
        </Pressable>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Email address</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="you@example.com"
          placeholderTextColor={COLORS.muted}
          style={styles.input}
        />
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Password</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="••••••••"
          placeholderTextColor={COLORS.muted}
          style={styles.input}
          onSubmitEditing={() =>
            void (mode === "signin" ? handleSignIn() : handleSignUp())
          }
        />
      </View>

      {error && <Text style={styles.errorText}>{error}</Text>}

      <Pressable
        disabled={busy}
        onPress={() => void (mode === "signin" ? handleSignIn() : handleSignUp())}
        style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={COLORS.accentInk} />
        ) : (
          <Text style={styles.primaryBtnText}>
            {mode === "signin" ? "Sign in & sync ledger" : "Create account"}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

export function AuthModal({ visible, clerkEnabled, onClose }: AuthModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>Optional cloud sync</Text>
              <Text style={styles.title}>KagazSaathi Account</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close sign in"
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={18} color={COLORS.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {clerkEnabled ? (
              <ClerkAuthForm onClose={onClose} />
            ) : (
              <View style={styles.formGap}>
                <View style={styles.noticeBox}>
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color={COLORS.accent}
                  />
                  <Text style={styles.noticeText}>
                    Add <Text style={styles.mono}>EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY</Text> in{" "}
                    <Text style={styles.mono}>mobile/.env</Text> and{" "}
                    <Text style={styles.mono}>CLERK_SECRET_KEY</Text> in{" "}
                    <Text style={styles.mono}>backend/.env</Text> to enable account sync.
                  </Text>
                </View>
              </View>
            )}

            <Pressable onPress={onClose} style={styles.guestBtn}>
              <Text style={styles.guestBtnText}>Continue as Guest</Text>
            </Pressable>

            <Text style={styles.footnote}>
              Guest mode stays on this device. Sign in to sync your bills across devices.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(32, 23, 30, 0.35)",
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 20,
    padding: 22,
    gap: 16,
    ...SOFT_SHADOW,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: { gap: 2 },
  eyebrow: {
    color: COLORS.accent,
    fontSize: 11.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  title: {
    color: COLORS.ink,
    fontSize: 21,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.4,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  formGap: { gap: 13 },
  oauthBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 11,
    ...SOFT_SHADOW,
  },
  oauthBtnText: {
    color: COLORS.ink,
    fontSize: 13.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  orRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.line,
  },
  orText: {
    color: COLORS.muted,
    fontSize: 11.5,
    fontFamily: FONTS.body,
  },
  modeRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  modePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: "center",
  },
  modePillActive: {
    backgroundColor: COLORS.card,
    ...SOFT_SHADOW,
  },
  modeText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  modeTextActive: {
    color: COLORS.ink,
    fontWeight: "700",
  },
  field: { gap: 6 },
  label: {
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  input: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.ink,
    fontSize: 14,
    fontFamily: FONTS.body,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : {}),
  },
  primaryBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: COLORS.accentInk,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  guestBtn: {
    marginTop: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  guestBtnText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  footnote: {
    marginTop: 4,
    color: COLORS.muted,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: "center",
    fontFamily: FONTS.body,
  },
  helperText: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FONTS.body,
  },
  boldText: {
    color: COLORS.ink,
    fontWeight: "700",
  },
  switchLink: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: FONTS.body,
    textAlign: "center",
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontFamily: FONTS.body,
  },
  noticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  noticeText: {
    flex: 1,
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FONTS.body,
  },
  mono: {
    fontFamily: FONTS.mono,
    color: COLORS.ink,
    fontSize: 12,
  },
  pressed: { opacity: 0.85 },
});
