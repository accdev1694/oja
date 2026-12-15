import { useSignUp, useOAuth } from "@clerk/clerk-expo";
import { Link, useRouter } from "expo-router";
import { useState, useCallback } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  View,
  Text,
  Platform,
  Pressable,
  Image,
} from "react-native";
import * as Haptics from "expo-haptics";
import * as WebBrowser from "expo-web-browser";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeKeyboardAwareScrollView } from "@/lib/keyboard/safeKeyboardController";

import {
  GlassScreen,
  GlassCard,
  GlassButton,
  GlassInput,
  colors,
  spacing,
  useGlassAlert,
} from "@/components/ui/glass";
import { redeemWhenReady } from "@/lib/invites/redeemWhenReady";
import { styles } from "./sign-up.styles";

WebBrowser.maybeCompleteAuthSession();

export default function SignUpScreen() {
  const { signUp, setActive, isLoaded } = useSignUp();
  const { startOAuthFlow: startGoogleOAuth } = useOAuth({ strategy: "oauth_google" });
  const { startOAuthFlow: startAppleOAuth } = useOAuth({ strategy: "oauth_apple" });
  const redeemCode = useMutation(api.invites.redeem);
  const { alert } = useGlassAlert();
  const tellIfRefused = useCallback(
    (result: Promise<string | null>) => { void result.then((problem) => { if (problem) alert("That code did not work", problem); }); },
    [alert]
  );
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [firstName, setFirstName] = useState("");
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const onOAuthPress = useCallback(async (provider: "google" | "apple") => {
    try {
      setIsLoading(true);
      setError("");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      const oAuthFlow = provider === "google" ? startGoogleOAuth : startAppleOAuth;
      const { createdSessionId, setActive: setActiveSession } = await oAuthFlow();

      if (createdSessionId) {
        await setActiveSession!({ session: createdSessionId });
        
        // Try to apply referral if present
        if (referralCode.trim()) tellIfRefused(redeemWhenReady(redeemCode, referralCode.trim()));

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace("/onboarding/welcome");
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message?: string }[] };
      const message = clerkErr?.errors?.[0]?.message || `${provider} sign up failed`;
      setError(message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoading(false);
    }
  }, [startGoogleOAuth, startAppleOAuth, router, referralCode, redeemCode, tellIfRefused]);

  const onSignUpPress = useCallback(async () => {
    if (!isLoaded) return;

    setIsLoading(true);
    setError("");

    try {
      await signUp.create({
        firstName: firstName.trim() || undefined,
        emailAddress,
        password,
      });

      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
      setPendingVerification(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message?: string }[] };
      const message = clerkErr?.errors?.[0]?.message || "Sign up failed";
      setError(message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoading(false);
    }
  }, [isLoaded, signUp, firstName, emailAddress, password]);

  const onVerifyPress = useCallback(async () => {
    if (!isLoaded) return;

    setIsLoading(true);
    setError("");

    try {
      const signUpAttempt = await signUp.attemptEmailAddressVerification({
        code,
      });

      if (signUpAttempt.status === "complete") {
        await setActive({ session: signUpAttempt.createdSessionId });

        // Apply referral code if present
        // Don't block signup, and don't wait: the account may need a moment before a code can be used
        if (referralCode.trim()) tellIfRefused(redeemWhenReady(redeemCode, referralCode.trim()));

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace("/onboarding/welcome");
      } else {
        setError("Verification incomplete");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    } catch (err: unknown) {
      const clerkErr = err as { errors?: { message?: string }[] };
      const message = clerkErr?.errors?.[0]?.message || "Verification failed";
      setError(message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setIsLoading(false);
    }
  }, [isLoaded, signUp, setActive, router, code, referralCode, redeemCode, tellIfRefused]);

  if (pendingVerification) {
    return (
      <GlassScreen>
        <SafeKeyboardAwareScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.xl }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bottomOffset={20}
        >
            <View style={styles.iconContainer}>
              <MaterialCommunityIcons name="email-check-outline" size={48} color={colors.accent.primary} />
            </View>
            <Text style={styles.title}>Verify your email</Text>
            <Text style={styles.subtitle}>
              We sent a verification code to {emailAddress}
            </Text>

            {error ? (
              <GlassCard variant="bordered" accentColor={colors.accent.error} style={styles.errorCard}>
                <Text style={styles.errorText}>{error}</Text>
              </GlassCard>
            ) : null}

            <GlassInput
              placeholder="Verification code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              iconLeft="shield-key-outline"
            />

            <View style={styles.spacer} />

            <GlassButton
              variant="primary"
              size="lg"
              onPress={onVerifyPress}
              loading={isLoading}
              disabled={isLoading || !code}
            >
              Verify
            </GlassButton>
        </SafeKeyboardAwareScrollView>
      </GlassScreen>
    );
  }

  return (
    <GlassScreen>
      <SafeKeyboardAwareScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing["2xl"], paddingBottom: insets.bottom + spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bottomOffset={20}
      >
          <Image
            source={require("@/assets/logo.png")}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.title}>Create account</Text>
          <Text style={styles.subtitle}>Start your budget-first shopping journey</Text>

          {error ? (
            <GlassCard variant="bordered" accentColor={colors.accent.error} style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
            </GlassCard>
          ) : null}

          <GlassInput
            placeholder="First name"
            value={firstName}
            onChangeText={setFirstName}
            autoCapitalize="words"
            autoComplete="given-name"
            iconLeft="account-outline"
          />

          <View style={{ height: spacing.sm }} />

          <GlassInput
            placeholder="Email"
            value={emailAddress}
            onChangeText={setEmailAddress}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            iconLeft="email-outline"
          />

          <View style={{ height: spacing.sm }} />

          <GlassInput
            placeholder="Got a code? (Optional)"
            value={referralCode}
            onChangeText={setReferralCode}
            autoCapitalize="characters"
            iconLeft="gift-outline"
          />

          <View style={{ height: spacing.sm }} />

          <GlassInput
            placeholder="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="password-new"
            iconLeft="lock-outline"
            iconRight={showPassword ? "eye-off-outline" : "eye-outline"}
            onPressIconRight={() => setShowPassword(!showPassword)}
          />

          <View style={styles.spacer} />

          <GlassButton
            variant="primary"
            size="lg"
            onPress={onSignUpPress}
            loading={isLoading}
            disabled={isLoading || !emailAddress || !password}
          >
            Create Account
          </GlassButton>

          {/* Divider */}
          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or sign up with</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* OAuth Buttons */}
          <View style={styles.oauthContainer}>
            <Pressable
              style={[styles.oauthButton, isLoading && styles.buttonDisabled]}
              onPress={() => onOAuthPress("google")}
              disabled={isLoading}
            >
              <MaterialCommunityIcons name="google" size={20} color={colors.text.primary} />
              <Text style={styles.oauthButtonText}>Google</Text>
            </Pressable>

            {Platform.OS === "ios" && (
              <Pressable
                style={[styles.oauthButton, isLoading && styles.buttonDisabled]}
                onPress={() => onOAuthPress("apple")}
                disabled={isLoading}
              >
                <MaterialCommunityIcons name="apple" size={20} color={colors.text.primary} />
                <Text style={styles.oauthButtonText}>Apple</Text>
              </Pressable>
            )}
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <Link href="/(auth)/sign-in" asChild>
              <Pressable>
                <Text style={styles.linkText}>Sign in</Text>
              </Pressable>
            </Link>
          </View>
      </SafeKeyboardAwareScrollView>
    </GlassScreen>
  );
}

