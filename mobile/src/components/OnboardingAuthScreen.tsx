import { useSignIn, useSignUp } from "@clerk/expo";
import { useSSO } from "@clerk/expo/experimental";
import { Ionicons } from "@expo/vector-icons";
import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { COLORS, FONTS, SOFT_SHADOW } from "../constants/theme";
import { BackgroundPattern } from "./BackgroundPattern";

WebBrowser.maybeCompleteAuthSession();

interface OnboardingAuthScreenProps {
  clerkEnabled: boolean;
  onContinueAsGuest: () => void;
}

const HIGHLIGHTS = [
  {
    icon: "scan-outline" as const,
    title: "Scan any bill, receipt, or notice",
    desc: "Sarvam Vision + 105B turn photos, PDFs, and alerts into exact amounts, due dates, and late penalties.",
  },
  {
    icon: "mic-outline" as const,
    title: "Log daily expenses by voice & listen back",
    desc: "Just say '499 ka Subscription liya hai' or '1200 Wifi ka recharge kiya hai'—and hear your total in Hindi, Tamil, Telugu, Bengali, or Marathi.",
  },
  {
    icon: "shield-checkmark-outline" as const,
    title: "Avoid late fees on every due date",
    desc: "Schedule custom calendar reminders and track every rupee saved across your household.",
  },
];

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

function ClerkOnboardingForm() {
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
      if (!createdSessionId) {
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
            <Text style={styles.primaryBtnText}>Verify & start tracking</Text>
          )}
        </Pressable>

        <Pressable onPress={() => setPendingVerification(false)}>
          <Text style={styles.switchLink}>← Back to create account</Text>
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
        <Text style={styles.orText}>or use email</Text>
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
            {mode === "signin" ? "Sign in" : "Create free account"}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

export function OnboardingAuthScreen({
  clerkEnabled,
  onContinueAsGuest,
}: OnboardingAuthScreenProps) {
  const { width } = useWindowDimensions();
  const isWide = width >= 860;

  return (
    <View style={styles.root}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={styles.topInner}>
          <View style={styles.brandRow}>
            <Image
              source={require("../../assets/kagazsaathi-logo.png")}
              style={[styles.brandLogo, isWide && styles.brandLogoWide]}
              resizeMode="contain"
              accessibilityLabel="KagazSaathi — आपका AI कागज़ साथी"
            />
            {isWide && (
              <View style={styles.badgePill}>
                <Text style={styles.badgeText}>Sarvam AI</Text>
              </View>
            )}
          </View>

          <Pressable
            onPress={onContinueAsGuest}
            style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
          >
            <Text style={styles.skipText}>Skip to Guest</Text>
            <Ionicons name="arrow-forward" size={14} color={COLORS.accent} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <BackgroundPattern />
        <View style={[styles.container, isWide && styles.containerWide]}>
          {/* Left Column: Onboarding Story */}
          <View style={[styles.leftCol, isWide && styles.leftColWide]}>
            <Text style={[styles.heroTitle, isWide && styles.heroTitleWide]}>
              Every bill, understood in{" "}
              <Text style={styles.heroAccent}>your own voice.</Text>
            </Text>

            <Text style={styles.heroSub}>
              Turn bills, notices, receipts, and daily spoken expenses into clear
              summaries, smart reminders, and effortless savings.
            </Text>

            <View style={styles.highlightsList}>
              {HIGHLIGHTS.map((item) => (
                <View key={item.title} style={styles.highlightCard}>
                  <View style={styles.highlightIconBox}>
                    <Ionicons
                      name={item.icon}
                      size={18}
                      color={COLORS.accent}
                    />
                  </View>
                  <View style={styles.highlightBody}>
                    <Text style={styles.highlightTitle}>{item.title}</Text>
                    <Text style={styles.highlightDesc}>{item.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Right Column: Auth Card (shown on top in mobile view) */}
          <View style={[styles.rightCol, isWide && styles.rightColWide]}>
            {!isWide && (
              <View style={styles.mobileLeadWrap}>
                <Text style={styles.mobileLeadTitle}>
                  Scan, speak & save{" "}
                  <Text style={styles.heroAccent}>every rupee.</Text>
                </Text>
              </View>
            )}
            <View style={styles.authCard}>
              <View style={styles.authCardHeader}>
                <Text style={styles.authCardEyebrow}>GET STARTED</Text>
                <Text style={styles.authCardTitle}>
                  Sign in or try as Guest
                </Text>
              </View>

              {clerkEnabled ? (
                <ClerkOnboardingForm />
              ) : (
                <View style={styles.noticeBox}>
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color={COLORS.accent}
                  />
                  <Text style={styles.noticeText}>
                    Clerk keys are not configured. You can jump straight into
                    Guest mode below.
                  </Text>
                </View>
              )}

              <Pressable
                onPress={onContinueAsGuest}
                style={({ pressed }) => [
                  styles.guestOutlineBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons
                  name="flash-outline"
                  size={15}
                  color={COLORS.ink}
                />
                <Text style={styles.guestOutlineText}>
                  Continue as Guest (Instant Demo)
                </Text>
              </Pressable>

              <Text style={styles.footnote}>
                Guest mode stays on this device. Sign in to sync your bills
                across devices.
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topHeader: {
    height: 60,
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#EAE5DC",
    backgroundColor: COLORS.bg,
    zIndex: 20,
  },
  topInner: {
    maxWidth: 1140,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  wordmark: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.5,
  },
  brandLogo: {
    width: 158,
    height: 46,
  },
  brandLogoWide: {
    width: 205,
    height: 56,
  },
  badgePill: {
    backgroundColor: COLORS.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  skipBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  skipText: {
    color: COLORS.accent,
    fontSize: 12.5,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  scroll: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scrollContent: {
    position: "relative",
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 18,
  },
  container: {
    maxWidth: 1100,
    width: "100%",
    alignSelf: "center",
    flexDirection: "column-reverse",
    gap: 18,
    zIndex: 1,
  },
  containerWide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 48,
  },
  leftCol: {
    gap: 16,
  },
  leftColWide: {
    flex: 1.15,
  },
  eyebrowPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  eyebrowText: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.7,
    fontFamily: FONTS.body,
  },
  heroTitle: {
    color: COLORS.ink,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.7,
  },
  heroTitleWide: {
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.2,
  },
  heroAccent: {
    color: COLORS.accent,
  },
  mobileLeadWrap: {
    paddingHorizontal: 4,
    paddingTop: 2,
    paddingBottom: 6,
    alignItems: "center",
  },
  mobileLeadTitle: {
    color: COLORS.ink,
    fontSize: 28,
    fontWeight: "800",
    lineHeight: 34,
    letterSpacing: -0.7,
    textAlign: "center",
    fontFamily: FONTS.display,
  },
  heroSub: {
    color: COLORS.muted,
    fontSize: 15,
    lineHeight: 23,
    fontFamily: FONTS.body,
  },
  highlightsList: {
    gap: 12,
    marginTop: 6,
  },
  highlightCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    ...SOFT_SHADOW,
  },
  highlightIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  highlightBody: {
    flex: 1,
    gap: 2,
  },
  highlightTitle: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  highlightDesc: {
    color: COLORS.muted,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONTS.body,
  },
  rightCol: {
    width: "100%",
  },
  rightColWide: {
    flex: 0.85,
    maxWidth: 440,
  },
  authCard: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 18,
    padding: 18,
    gap: 11,
    ...SOFT_SHADOW,
  },
  authCardHeader: {
    gap: 2,
    marginBottom: 2,
  },
  authCardEyebrow: {
    color: COLORS.accent,
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.8,
    fontFamily: FONTS.body,
  },
  authCardTitle: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: "800",
    fontFamily: FONTS.display,
    letterSpacing: -0.4,
  },
  formGap: { gap: 12 },
  oauthBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.recessed,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 11,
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
  field: { gap: 5 },
  label: {
    color: COLORS.ink,
    fontSize: 12.5,
    fontWeight: "600",
    fontFamily: FONTS.body,
  },
  input: {
    backgroundColor: COLORS.recessed,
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
    marginTop: 2,
  },
  primaryBtnText: {
    color: COLORS.accentInk,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  guestOutlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: COLORS.surface,
    borderColor: COLORS.line,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 11,
  },
  guestOutlineText: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: FONTS.body,
  },
  footnote: {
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
    backgroundColor: COLORS.recessed,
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
  pressed: { opacity: 0.85 },
});
